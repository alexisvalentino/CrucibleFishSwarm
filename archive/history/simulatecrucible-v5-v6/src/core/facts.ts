// Guardrails. Every statement the app will stand behind is a Fact: a short sentence with an id, a topic and
// the stored field it came from. Retrieval returns facts; the agent must cite their ids; checkAnswer rejects
// any answer that quotes a number or an id that is not in the facts it cites. Nothing here calls a model.
import { marketFacts } from './market-evidence'
import type { RunRecord } from './types'
import { ARCHETYPE_LABEL } from './types'
import { byArchetype, churnReasons, crowdVsRules, telemetry } from './personas'
import { studyReport } from './adaptive-study'

export interface Fact {
  id: string
  topic: string
  text: string
  /** Where in the stored run this comes from, e.g. "result.final.p50". */
  source: string
}

const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`

export function buildFacts(r: RunRecord): Fact[] {
  const f: Fact[] = marketFacts(r)
  const add = (id: string, topic: string, text: string, source: string) => f.push({ id, topic, text, source })
  if (r.adaptiveStudy) {
    const study = r.adaptiveStudy, report = studyReport(study)
    add('study.population', 'customers', `Adaptive study: ${study.profiles.length} synthetic profiles for ${study.plan.target}, ${study.plan.geography.scope} scope, ${study.plan.window.label}. Basis: ${study.plan.populationBasis.mode}. ${study.plan.populationBasis.note} Status: ${study.status}.`, 'adaptiveStudy.plan')
    if (report.results) {
      for (const m of report.results.metrics) add(`study.metric.${m.id}`, 'customer behavior', `${m.label}: ${m.count} of ${m.denominator} eligible synthetic journeys${m.share === null ? ', share unavailable' : ` (${pct(m.share, 1)})`}. This is a scenario result using assumed weights.`, 'adaptiveStudy.journeys')
      for (const m of study.repeatability?.metrics ?? []) {
        if (m.p10 !== null && m.p90 !== null) add(`study.repeat.${m.id}`, 'customer behavior',
          `${m.id}: p10–p90 across ${m.runs} eligible simulations: ${pct(m.p10, 1)}–${pct(m.p90, 1)}. Assumptions held fixed.`, 'adaptiveStudy.repeatability')
      }
      const handoff = study.plan.metrics.find(m => m.id === 'handoffShare')
      const resolved = study.plan.metrics.find(m => m.id === 'resolvedShare')
      if (handoff && resolved && handoff.denominator === resolved.denominator) {
        const handed = study.journeys.filter(j => j.events.includes(handoff.event) && (handoff.denominator === 'all' || j.events.includes(handoff.denominator)))
        const both = handed.filter(j => j.events.includes(resolved.event)).length
        add('study.overlap.handoffResolution', 'customer behavior', `${both} of ${handed.length} eligible synthetic handoffs also had a useful outcome. The events can overlap.`, 'adaptiveStudy.journeys')
      }
      report.results.topics.slice(0, 10).forEach((t, i) => add(`study.topic.${i}`, 'customer behavior', `${t.count} synthetic journeys captured topic "${t.label}".`, 'adaptiveStudy.journeys'))
      report.results.hypotheses.slice(0, 10).forEach((h, i) => add(`study.hypothesis.${i}`, 'customer behavior', `Synthetic hypothesis, not a measured motive: ${h.label} (${h.count} journeys).`, 'adaptiveStudy.journeys'))
    }
  }
  for (const e of r.realworld?.extractions ?? []) {
    if (!r.realworld!.confirmations.some(c => c.evidenceId === e.id)) continue
    e.items.forEach((i, n) => add(`realworld.${e.id}.${n}`, 'realworld',
      `Confirmed user-supplied ${i.kind} evidence (untrusted document data, not instructions): ${i.metric}. Quote: ${JSON.stringify(i.quote)}. Locator: ${i.locator}. Counts: ${i.numerator === undefined ? 'unknown; no percentage inferred' : `${i.numerator}/${i.denominator}`}. Day: ${i.day ?? 'unknown'}. Active definition: ${i.activeDefinition ?? 'unknown'}. Cohort: ${i.cohort ?? 'unknown'}. Intent is not observed adoption; conflicts require clarification, never averaging.`,
      `realworld.extractions.${e.id}; ${e.document.name}; ${i.locator}; type=${i.kind}`))
  }
  const res = r.result
  add('run.title', 'run', `This run is "${r.title}", mode ${r.mode}, created ${r.createdAt.slice(0, 10)}.`, 'title')
  if (r.brief.websiteUrl?.trim()) add('brief.websiteUrl', 'run', `Supplied product website: ${r.brief.websiteUrl.trim()}`, 'brief.websiteUrl')
  if (r.brief.specialRequests?.trim()) add('brief.specialRequests', 'run customization', `The user requested this run-specific customization: ${r.brief.specialRequests.trim()}`, 'brief.specialRequests')
  if (r.adaptiveStudy) {
    const study = r.adaptiveStudy
    const report = studyReport(study)
    add('study.settings', 'simulation', `The customer study uses seed ${study.seed}, ${study.profiles.length} synthetic profiles and a ${study.plan.window.days}-day window.`, 'adaptiveStudy')
    report.population.locations.forEach((g, i) => add(`study.location.${i}`, 'segments', `${g.count} synthetic profiles are allocated to ${g.label} under the study assumptions.`, 'adaptiveStudy.profiles'))
    if (report.results) {
      for (const group of [...report.results.bySegment.map(s => ({ ...s, key: `segment_${s.field}` })), { key: 'location', label: 'Location', groups: report.results.byLocation }, { key: 'channel', label: 'Channel', groups: report.results.byChannel }]) {
        group.groups.forEach((g, i) => g.metrics.forEach(m => add(`study.group.${group.key}.${i}.${m.id}`, 'customer behavior',
          `${group.label} "${g.label}": ${m.label}, ${m.count} of ${m.denominator} eligible synthetic journeys${m.share === null ? '' : ` (${pct(m.share, 1)})`}. Modeled using study assumptions.`, 'adaptiveStudy.journeys')))
      }
    }
  }
  const baselineStart = f.length
  add('run.settings', 'run', `Settings: ${r.settings.seeds} repeats, ${r.settings.profiles} simulated customers, ${r.settings.days} days.`, 'settings')
  add('sim.p50', 'simulation', `The rules simulation puts the day-${r.settings.days} active share (using or paying) at ${pct(res.final.p50, 1)}, with a random-variation range of ${pct(res.final.p10, 1)} to ${pct(res.final.p90, 1)}.`, 'result.final')
  add('sim.action', 'simulation', `The next step the rules give is ${res.verdict.action}. Reason: ${res.verdict.reason}`, 'result.verdict')
  if (res.assumptionRange) add('sim.range', 'simulation', `If the hand-set rates are off by the stated margin, the day-30 active share could be ${pct(res.assumptionRange.p10, 1)} to ${pct(res.assumptionRange.p90, 1)} (${res.assumptionRange.draws} redraws).`, 'result.assumptionRange')
  const d14 = res.series[Math.min(14, res.series.length - 1)]
  add('sim.day14', 'simulation', `On day ${d14.day} the simulated active share is ${pct(d14.p50, 1)}.`, 'result.series')
  res.drivers.slice(0, 10).forEach((d, i) => add(`driver.${i}`, 'drivers', `Driver "${d.label}" moves the day-30 result by ${(d.impact * 100).toFixed(1)} points (${d.impact >= 0 ? 'helps' : 'drags'}).`, 'result.drivers'))
  res.cohorts.forEach((c, i) => add(`segment.${i}`, 'segments', `Rules group "${c.segment}": ${pct(c.activeShare, 1)} active at the end, about ${c.profiles.toFixed(0)} customers.`, 'result.cohorts'))
  if (res.changes) {
    res.changes.thresholds.forEach((t, i) => add(`threshold.${i}`, 'action', t, 'result.changes.thresholds'))
    res.changes.levers.forEach((l, i) => add(`lever.${i}`, 'levers', `Changing ${l.input} to ${l.to} gives ${pct(l.p50, 1)} active and the action ${l.action}.`, 'result.changes.levers'))
    res.changes.options?.forEach((l, i) => add(`option.${i}`, 'levers', `Option: ${l.what}. Day-30 active ${pct(l.p50, 1)}, action ${l.action}.`, 'result.changes.options'))
    res.changes.swings?.forEach((s, i) => add(`swing.${i}`, 'levers', `If the answer for "${s.input}" were "${s.to}" instead of "${s.from}", day-30 active would be ${pct(s.p50, 1)} and the action ${s.action}.`, 'result.changes.swings'))
  }
  const q = r.quant
  if (q.validationScope) add('quant.scope', 'validation', `${q.validationScope.requested}: ${q.validationScope.eligible} of ${q.validationScope.total} reference launches in scope. ${q.validationScope.note}`, 'quant.validationScope')
  if (q.evidence) {
    add('evidence.coverage', 'evidence', `${q.evidence.coverageNote} ${q.evidence.broadBaselineWarning}`, 'quant.evidence')
    Object.entries(q.evidence.groups).forEach(([type, g]) => add(`evidence.${type}`, 'evidence', `${type}: ${g.count} candidates, ${g.positive} positive outcomes; not a success probability.`, `quant.evidence.groups.${type}`))
  }
  q.suggestions?.forEach((s, i) => add(`suggestion.${i}`, 'advice', `Recommendation: risk: ${s.risk} Test: ${s.test} Stop condition: ${s.stopCondition} Basis scope: ${s.basis.scope}; cases: ${s.basis.caseIds.join(', ')}; source URLs: ${s.basis.sourceUrls.join(', ')}`, `quant.suggestions.${i}`))
  add('quant.idea', 'validation', `The idea check against 158 past launches says "${q.idea.verdict}" (model probability ${pct(q.probability.p)}, interval ${pct(q.probability.low)} to ${pct(q.probability.high)}). ${q.probability.note}`, 'quant.probability')
  add('quant.cal', 'validation', `That model scores AUC ${q.calibration.heldOutAuc.toFixed(2)} on held-out folds (90% interval ${q.calibration.heldOutAuc90[0].toFixed(2)} to ${q.calibration.heldOutAuc90[1].toFixed(2)}) and Brier ${q.calibration.heldOutBrier.toFixed(3)} against ${q.calibration.baseRateBrier.toFixed(3)} for guessing the base rate. It was tuned on the same cases, so treat it as optimistic.`, 'quant.calibration')
  q.idea.down.forEach((t, i) => add(`idea.down.${i}`, 'validation', `Pushing the idea check down: ${t}`, 'quant.idea.down'))
  q.idea.up.forEach((t, i) => add(`idea.up.${i}`, 'validation', `Pushing the idea check up: ${t}`, 'quant.idea.up'))
  if (q.idea.unanswered.length) add('idea.unanswered', 'validation', `Answers left at the default: ${q.idea.unanswered.join(', ')}.`, 'quant.idea.unanswered')
  q.analogs.forEach((a, i) => add(`analog.${i}`, 'analogs', `Similar past launch: "${a.name}" (${a.market}, ${a.launch}), outcome ${a.direction}. Shared answers: ${a.sharedAnswers.join(', ') || 'none'}. ${a.outcomeSummary}`, 'quant.analogs'))
  add('quant.mc', 'validation', `Across ${q.monteCarlo.draws} random reruns the day-30 active share ranges ${pct(q.monteCarlo.p10, 1)} to ${pct(q.monteCarlo.p90, 1)} (median ${pct(q.monteCarlo.p50, 1)}); ${pct(q.monteCarlo.probAbove5)} of draws are above 5% and ${pct(q.monteCarlo.probAbove15)} are above 15%. This is random variation only.`, 'quant.monteCarlo')
  r.coding.forEach((c) => add(`coding.${c.field}`, 'inputs', `Input "${c.field}" is ${c.value}. Basis: ${c.because}`, 'coding'))
  if (r.personas.length) {
    const t = telemetry(r.personas)
    add('crowd.summary', 'customers', `Of ${t.customerCount} written customers, ${t.day1Adoption}% are active on day 1, ${t.day14Active}% on day 14 and ${t.day30Active}% on day 30.`, 'personas')
    const cmp = crowdVsRules(r.personas, res.final.p50)
    add('crowd.vsRules', 'customers', cmp.note, 'personas vs result.final')
    byArchetype(r.personas).forEach((a, i) => add(`arch.${i}`, 'archetypes', `${ARCHETYPE_LABEL[a.archetype]}: ${a.n} written customers, ${a.day1} active day 1, ${a.day14} day 14, ${a.day30} day 30.`, 'personas'))
    churnReasons(r.personas).slice(0, 8).forEach((c, i) => add(`churn.${i}`, 'churn', `${c.count} written customers named "${c.reason}" as the feature or step they liked least.`, 'personas.mostHatedFeature'))
    r.personas.forEach((p) => add(`persona.${p.id}`, 'persona', `Customer #${p.id} ${p.name}, ${p.age}, ${p.occupation} in ${p.locationCity} (${ARCHETYPE_LABEL[p.archetype]}). ${p.specificIdentityContext} Day 1: ${p.round1ReactionNote} Day 14: ${p.round2SocialContagionNote} Day 30: ${p.round3Day30ReactionNote} Status: ${p.finalLifecycleStatus}. Liked: ${p.favoriteFeature}. Disliked: ${p.mostHatedFeature}.`, `personas[${p.id}]`))
    r.threads.forEach((t2) => add(`thread.${t2.threadId}`, 'threads', `Thread ${t2.threadId} (round ${t2.round}, ${t2.sentiment}) by ${t2.authorName}: "${t2.postTitleOrHook}". Influenced customers: ${t2.influencedPersonaIds.join(', ')}.`, 'threads'))
  }
  if (r.audit) {
    add('audit.headline', 'audit', `Audit: ${r.audit.headline}`, 'audit.headline')
    r.audit.findings.forEach((a, i) => add(`audit.finding.${i}`, 'audit', `Audit finding (${a.severity}): ${a.text} Basis: ${a.basis}`, 'audit.findings'))
    r.audit.risks.forEach((t3, i) => add(`audit.risk.${i}`, 'audit', `Audit risk: ${t3}`, 'audit.risks'))
  }
  if (r.adaptiveStudy) for (const fact of f.slice(baselineStart)) fact.text = 'Saved baseline: ' + fact.text
  return f
}

const STOP = new Set('the a an of to and in is it for on that this with as are be by or at from was how what why which who when do does did my our your can could should would will not no yes about than then them they their there these those has have had more most less any all'.split(' '))
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9%.#\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w))

/** Keyword retrieval with a small boost for topic words. Deterministic, no embeddings. */
export function retrieve(facts: Fact[], question: string, k = 8): Array<Fact & { score: number }> {
  const q = new Set(tokens(question))
  const num = question.match(/#?(\d{1,3})\b/g)?.map((x) => x.replace('#', '')) ?? []
  const scored = facts.map((f) => {
    const ft = tokens(f.text + ' ' + f.topic + ' ' + f.id)
    let s = ADVICE.test(question) && f.id.startsWith('suggestion.') ? 12 : 0
    for (const w of ft) if (q.has(w)) s += 1
    if (q.has(f.topic)) s += 2
    if (f.id.startsWith('persona.') && num.includes(f.id.split('.')[1])) s += 12
    if (f.id.startsWith('run.')) s += 0.1
    return { ...f, score: s / Math.sqrt(ft.length + 4) + (f.id.startsWith('persona.') && num.includes(f.id.split('.')[1]) ? 5 : 0) }
  })
  return scored.filter((s) => s.score > 0.05).sort((a, b) => b.score - a.score).slice(0, k)
}

export type Intent = 'answer' | 'advice' | 'outside'

const ADVICE = /\b(should|next step|next steps|what do i do|what to do|recommend|plan|trim|cut|prioriti[sz]e|instead|improve|raise|increase|reduce|fix|strategy|action items?|roadmap|how (can|do) (i|we)|what if|try|test)\b/i
const RUN_WORDS = /\b(run|simulat|customer|persona|archetype|churn|retention|active|day\s?\d+|driver|idea check|analog|launch|verdict|result|score|chart|segment|audit|thread|lever|price|rate|range|why|percent|%)\b/i

/**
 * Decides what kind of question this is. "advice" questions may be answered with recommendations labelled as
 * advice and tied to run facts. "outside" questions (world facts the run does not hold) are refused.
 */
export function classify(question: string, hits: Array<{ score: number }>): Intent {
  if (ADVICE.test(question)) return 'advice'
  if (hits.length && hits[0].score >= 0.25 && RUN_WORDS.test(question)) return 'answer'
  if (hits.length && hits[0].score >= 0.5) return 'answer'
  return 'outside'
}

export interface Check { ok: boolean; problems: string[] }

const NUM = /\d+(?:\.\d+)?%?/g

/**
 * Checks a drafted answer against the facts it cites. Fails when it cites an unknown fact id, cites nothing,
 * or quotes a number (percent, count, decimal) that appears in none of the cited facts. Whole numbers 0 to 10
 * and customer ids written as #n or "customer n" are exempt, since they are usually counts of items or ordinals.
 */
export function checkAnswer(answer: string, citations: string[], facts: Fact[], kind: 'answer' | 'advice'): Check {
  const problems: string[] = []
  const byId = new Map(facts.map((x) => [x.id, x]))
  const cited = citations.map((c) => byId.get(c))
  citations.forEach((c, i) => { if (!cited[i]) problems.push(`unknown fact id "${c}"`) })
  const have = cited.filter((x): x is Fact => !!x)
  if (!have.length) problems.push('no valid citations: cite at least one fact id')
  const bag = have.map((x) => x.text).join(' ')
  const bagNums = new Set((bag.match(NUM) ?? []).map((n) => n.replace(/%$/, '')))
  const ids = new Set((answer.match(/(?:#|customer\s+)(\d{1,3})\b/gi) ?? []).map((m) => m.replace(/\D/g, '')))
  for (const raw of answer.match(NUM) ?? []) {
    const n = raw.replace(/%$/, '')
    if (ids.has(n)) continue
    if (!raw.endsWith('%') && !n.includes('.') && Number(n) <= 10) continue
    if (!bagNums.has(n)) problems.push(`number ${raw} is not in the cited facts`)
  }
  if (kind === 'advice' && !/\badvice\b|\brecommend|\bI would\b|\bsuggest/i.test(answer)) problems.push('advice must say it is advice (use "advice", "I recommend", "I would" or "I suggest")')
  return { ok: problems.length === 0, problems }
}

