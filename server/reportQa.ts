type Prose = { name: string; text: string; strict: boolean }
type Metric = { labels: RegExp; values: number[]; rate?: boolean; rateOnly?: boolean }
type Token = { value: number; raw: string; whole: boolean; offset: number }

export function reportCopyProse(text: string): Prose[] {
  try {
    const { nextStepCallout, ...metrics } = JSON.parse(text) as Record<string, unknown>
    return [
      { name: 'report_copy.json', text: JSON.stringify(metrics), strict: true },
      { name: 'report_copy.json(nextStep)', text: String(nextStepCallout ?? ''), strict: false },
    ]
  } catch {
    return [{ name: 'report_copy.json', text, strict: true }]
  }
}

function percentageTokens(text: string): Token[] {
  return [...text.matchAll(/([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%/g)].map(match => ({
    value: Number(match[1]), raw: match[1], whole: !match[1].includes('.'), offset: match.index ?? 0,
  }))
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function rates(...values: unknown[]) {
  return values.flat().filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1).map(v => v * 100)
}

function medianMetric(text: string) {
  return /(?:\bp\s*50\b|\bmedian\b)/i.test(text) && !/\b(?:range|band|interval|between|uncertainty|p10|p90)\b/i.test(text)
}

function metricFor(clause: string, sim: Record<string, unknown>, audit: Record<string, unknown>): Metric | undefined {
  const ma = object(sim.modelA), mb = object(sim.modelB), mc = object(sim.modelC)
  const unit = object(sim.unitEconomicsSim), written = object(audit.writtenSummary)
  const active = /\b(?:active|retention|retained|day[-\s]*\d+\s+(?:activity|usage))\b/i
  const writtenIntent = /\b(?:written|stated)\b.{0,55}\bday[-\s]*\d+\s+intent\b/i.test(clause)
  const specific: Metric[] = [
    { labels: /\bgross\s+margin\b/i, values: rates(unit.grossMargin), rate: true },
    { labels: /\bmonthly\s+churn\b/i, values: rates(unit.monthlyChurnRate), rate: true },
    { labels: /\b(?:historical|past launches|benchmarks?)\b[^%]{0,70}\b(?:scaled|scale rate)\b|\b(?:scaled|scale rate)\b[^%]{0,70}\b(?:historical|past launches)\b/i,
      values: rates(mc.bandScaledRate), rate: true },
  ]
  const match = specific.find(metric => metric.labels.test(clause))
  if (match) return match

  if (active.test(clause) || writtenIntent) {
    if ((writtenIntent || /\b(?:written|stories|personas)\b/i.test(clause)) && typeof written.total === 'number' && written.total > 0) {
      const count = /\bday[-\s]*14\b/i.test(clause) ? written.day14Active : written.day30Active
      return { labels: active, values: typeof count === 'number' ? rates(count / written.total) : [], rate: true }
    }
    // Don't interpret a named scenario or segment as a baseline claim, but still enforce rate bounds.
    if (/\b(?:variants?|scenarios?|levers?|bundles?|vs\.?|monte carlo|each|alternative|stress test|segment|core urban|power user|budget|late majority)\b/i.test(clause)) {
      return { labels: active, values: [], rate: true, rateOnly: true }
    }
    const day = /\bday[-\s]*(\d+)\b/i.exec(clause)?.[1]
    const horizon = Number(sim.days ?? ma.horizonDays ?? 30)
    const median = medianMetric(clause) || /(?:^|\b)(?:simulation|model|rules|customers|users|buyers)\b.*\b(?:found|stay(?:ed)?|retain(?:ed)?|remain(?:ed)?)\b/i.test(clause)
    const midpoint = day === '14' && horizon !== 14 ? ma.day14P50 : ma.day30P50
    const spread = day === '14' && horizon !== 14 ? [ma.day14P10, ma.day14P90] : [ma.day30P10, ma.day30P90, ma.assumptionRange]
    const values = day && Number(day) !== horizon && day !== '14' ? [] : rates(midpoint, ...(median ? [] : spread))
    return { labels: active, values, rate: true }
  }
  // Headline copy can omit the noun "active" when presenting the Rules P50.
  if (/\bP50\b/i.test(clause) && /\b(?:rules|recommends|day[-\s]*\d+)\b/i.test(clause) &&
      !/\b(?:journey|variant|scenario|monte carlo|ltv|written|wtp)\b/i.test(clause)) {
    const days = [...clause.matchAll(/\bday[-\s]*(\d+)\b/gi)].map(value => Number(value[1]))
    const horizon = Number(sim.days ?? ma.horizonDays ?? 30)
    const values = days.length && !days.includes(horizon) ? [] : rates(ma.day30P50, ma.day30P10, ma.day30P90, ma.assumptionRange)
    if (days.includes(14)) values.push(...rates(ma.day14P50, ma.day14P10, ma.day14P90))
    return { labels: /\bP50\b/i, rate: true, values }
  }
  if (!/\b(?:conditional|among|of (?:those|(?:the\s+)?engaged)|after|variant)\b/i.test(clause)) {
    const pc = object(mb.primaryCounts)
    const repeat = object(mb.repeatability)
    for (const [stage, labels] of [
      ['landed', /\b(?:landed|landing rate)\b/i], ['engaged', /\b(?:engage[ds]?|engaging|engagement rate)\b/i],
      ['submitted', /\b(?:submitted|submitting|activation(?: rate)?|activated|activating)\b/i],
      ['returned', /\b(?:returned|returning|return rate|repeat visits|day[-\s]*\d+\s+return)\b/i],
    ] as const) {
      if (!labels.test(clause)) continue
      const record = object(repeat[`${stage}Rate`])
      const primary = typeof pc[stage] === 'number' && typeof pc.population === 'number' && pc.population > 0 ? pc[stage] / pc.population : null
      return { labels, rate: true, values: rates(primary, record.p50, ...(medianMetric(clause) ? [] : [record.p10, record.p90])) }
    }
  }
  return undefined
}

function percentageClauses(sentence: string, hasMetric: (text: string) => boolean, ignoreProposedTargets = false): string[] {
  if (ignoreProposedTargets && /\b(?:to|between)\b/i.test(sentence) &&
    [...percentageTokens(sentence)].length > 1 && /\b(?:activation|engage|return|submit|active)\b/i.test(sentence)) return [sentence]
  // Counts and denominators often follow the rate in parentheses. Don't split them off.
  const pieces: string[] = []
  let depth = 0, start = 0
  for (const match of sentence.matchAll(/[()]|,\s+(?:(?:and|yet)\s+)?|\s+(?:and|when)\s+/gi)) {
    if (depth === 0 && match[0] === ' and ') {
      const before = sentence.slice(start, match.index)
      const after = sentence.slice(match.index + match[0].length)
      if (!percentageTokens(before).length || !percentageTokens(after).length) continue
    }
    if (match[0] === '(') depth++
    else if (match[0] === ')') depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      pieces.push(sentence.slice(start, match.index))
      start = match.index + match[0].length
    }
  }
  pieces.push(sentence.slice(start))
  const claims: string[] = []
  let current = pieces[0]
  for (const piece of pieces.slice(1)) {
    const selectedMultipleRates = /\b(?:or|between)\b/i.test(sentence) && /\b(?:engage|submitted|return|activate)\b/i.test(sentence)
    if (percentageTokens(current).length && percentageTokens(piece).length &&
      (ignoreProposedTargets || hasMetric(current) && hasMetric(piece) || selectedMultipleRates)) {
      claims.push(current)
      current = piece
    } else current += ` ${piece}`
  }
  return [...claims, current]
}

export function reconcileReportPercentages(
  prose: Prose[], sim: Record<string, unknown>, audit: Record<string, unknown>,
  verifiedTables: string, structuredAllowed: number[], takeRate?: number,
) {
  // Only measured/derived rows and structured output can support numeric prose.
  // Headings contain untrusted brief text and are not data rows.
  const rows = verifiedTables.split('\n').filter(line => line.startsWith('|')).join('\n')
  const allowed = [...new Set([0, 100, ...percentageTokens(rows).map(token => token.value), ...structuredAllowed,
    ...(typeof takeRate === 'number' ? [takeRate] : [])].filter(Number.isFinite))]
  const target = /\b(?:proposed (?:threshold|target|pass bar)|pass bar|fail bar|stop (?:if|when)|revise (?:if|when)|expand (?:if|when)|precommitted (?:target|threshold)|guardrail)\b/i
  const hard = new Set<string>(), minor = new Set<string>()
  for (const part of prose) {
    // A contrast starts a new claim even if only one side contains a percentage.
    // In enumerations, split only when each item has a percentage and a metric of its own.
    const proposedThreshold = !part.strict && part.name === 'pilot_plan.md' &&
      /\b(?:proposed (?:management )?(?:target|threshold)|thresholds? (?:below|are) (?:proposed|management)|not measured real-world)\b/i.test(part.text)
    const clauses = part.text.split('\n').flatMap(line => {
      const cells = line.startsWith('|') ? line.split('|') : [line]
      const decisionRow = proposedThreshold && /^\s*\*\*(?:expand|revise|stop)\*\*\s*$/i.test(cells[1] ?? '')
      const thresholdsStart = part.text.indexOf('Proposed Trigger Thresholds')
      const decisionThresholds = decisionRow && thresholdsStart >= 0 && part.text.indexOf(line) > thresholdsStart
      return cells.flatMap((cell, index) => cell.split(/[;"]|[.!?](?=\s)|,\s+(?:while|whereas|but)\b|,\s+(?:and\s+)?(?=(?:our|the)\s+(?:historical check|(?:\d+\s+)?written customer stories)\b)/i)
        .flatMap(sentence => percentageClauses(sentence, text => Boolean(metricFor(text, sim, audit)), decisionThresholds && index === 2))
        .map(clause => ({ clause, pilotThresholdContext: decisionThresholds && index === 2 })))
    })
    for (const { clause, pilotThresholdContext } of clauses) {
      const metric = metricFor(clause, sim, audit)
      const explicitMeasuredClaim = /\b(?:simulation found|observed|measured)\b/i.test(clause)
      for (const token of percentageTokens(clause)) {
        const key = `${part.name}:${token.raw}%`
        const context = clause.slice(Math.max(0, token.offset - 35), token.offset + token.raw.length + 45)
        const conf = /(?:ci|confidence interval|credible interval)\b/i.test(clause.slice(token.offset + token.raw.length + 1, token.offset + token.raw.length + 25))
        const relativeChange = /\b(?:increase|decrease|lift|growth|grew|drop|fell|change|more|less|higher|lower|delta|points)\b/i.test(context)
        const impossible = !Number.isFinite(token.value) || (metric?.rate && !relativeChange && (token.value < 0 || token.value > 100))
        if (impossible) { hard.add(key); continue }
        if (conf && [80, 90, 95, 99].includes(token.value)) continue
        if (!part.strict && !explicitMeasuredClaim && (target.test(clause) || pilotThresholdContext)) continue
        // Clearly named baseline metrics must not borrow another metric's value. For generic prose,
        // keep the existing small rounding allowance against the deterministic outputs only.
        const candidates = metric && !metric.rateOnly && !relativeChange ? metric.values : allowed
        const distance = candidates.reduce((best, value) => Math.min(best, Math.abs(value - token.value)), Infinity)
        const tolerance = token.whole ? 0.6 : 0.15
        if (distance <= tolerance) continue
        if ((!metric || metric.rateOnly || relativeChange) && distance <= 2) minor.add(key)
        else hard.add(key)
      }
    }
  }
  return { hard: [...hard], minor: [...minor] }
}

export function reconcileReportTables(verifiedTables: string, sim: Record<string, unknown>, audit: Record<string, unknown>) {
  const ma = object(sim.modelA), mb = object(sim.modelB)
  const counts = object(mb.primaryCounts), written = object(audit.writtenSummary)
  const horizon = Number(sim.days ?? ma.horizonDays ?? 30)
  const rows = new Map<string, string[]>()
  for (const line of verifiedTables.split('\n')) {
    if (!line.startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map(text => text.trim())
    if (cells[0] && !rows.has(cells[0])) rows.set(cells[0], cells)
  }
  const errors: string[] = []
  const compare = (label: string, column: number, value: unknown) => {
    const display = rows.get(label)?.[column]
    if (typeof value !== 'number' || !Number.isFinite(value) || display !== `${(value * 100).toFixed(1)}%`) errors.push(label)
  }
  compare(`Rules Day-${horizon} Active (P50)`, 3, ma.day30P50)
  const den = Number(counts.population)
  for (const [label, stage] of [['Landed', 'landed'], ['Engaged', 'engaged'], ['Submitted / Activated', 'submitted'], ['Returned', 'returned']]) {
    const numerator = Number(counts[stage])
    const row = rows.get(label)
    if (!Number.isSafeInteger(den) || den <= 0 || !Number.isSafeInteger(numerator) || !row ||
      Number(row[1]?.replace(/,/g, '') || NaN) !== numerator || Number(row[2]?.replace(/,/g, '') || NaN) !== den) {
      errors.push(label); continue
    }
    compare(label, 3, numerator / den)
  }
  if (typeof written.day30Active === 'number' && typeof written.total === 'number' && written.total > 0) {
    compare('Written Personas Day-30 Active', 3, written.day30Active / written.total)
  }
  return errors
}