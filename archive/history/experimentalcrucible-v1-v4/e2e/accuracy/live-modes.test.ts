// Live test: each idea through Baseline, AI-Assisted and Customer Data, with real OpenAI calls.
//   AI-Assisted: 3 repeats per idea, to see how much the AI effect varies run to run.
//   Customer Data: the "middling" world's day-14 upload from synthetic Stripe and usage logs.
//   AI audit: one per mode per idea (rep 1), scored against a usefulness checklist.
// Needs `npm run dev` with OPENAI_API_KEY. About 45 OpenAI calls and 10–20 minutes (rate limits).
// Run: npm run accuracy:live
import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ACTION_NAME } from '../../src/engine/actions'
import { plan } from '../../src/engine/advice'
import { defaultSensitivity } from '../../src/engine/drivers'
import { BASE_SEED, simMarket } from '../../src/engine/market'
import { reduceCustomerFile } from '../../src/engine/privacy'
import { runContext } from '../../src/engine/run-context'
import { runEnsemble } from '../../src/engine/simulate'
import type { EnsembleResult, RunConfig, RunMode } from '../../src/engine/types'
import { IDEAS, WORLDS } from './ideas'
import { EXPORT_DAY, generateLogs, toCsv, toStatusRows } from './synthetic-logs'

const BASE = process.env.E2E_URL ?? 'http://localhost:4740'
const REPEATS = 3
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const cfg = (over: Partial<RunConfig>): RunConfig => ({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), ...over })

async function post(path: string, body: unknown) {
  for (let wait = 0; ; wait++) {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (r.status !== 429 || wait >= 12) return { status: r.status, body: await r.json() }
    console.log(`${path}: rate limited, waiting 60 s`)
    await new Promise((res) => setTimeout(res, 60_000))
  }
}

/** Phrases that present simulated results as real demand. */
const OVERCLAIM = /\b(will (buy|pay|sign up)|proven demand|real demand (is|exists)|guaranteed|market (size|demand) (is|of))\b/i
/** A sentence that claims real demand. "Does not show that owners will pay" is a caveat, not a claim. */
export const overclaim = (text: string) =>
  text.split(/(?<=[.!?])\s+/).find((s) => OVERCLAIM.test(s) && !/\b(not|no|never|doesn't|does not|isn't|cannot|can't|unproven|whether)\b|\b(needs?|has|have) to (show|prove)\b/i.test(s)) ?? null

/** Usefulness checklist for one audit, scored from what the server returned. */
function scoreAudit(a: any, r: EnsembleResult, ctxText: string) {
  const text = [a.take, ...a.findings.map((x: any) => `${x.point} ${x.detail}`), ...a.caveats.map((x: any) => `${x.point} ${x.detail}`), ...a.doNext.map((s: any) => s.step), ...a.blindSpots.map((b: any) => `${b.risk} ${b.why}`)].join(' ')
  const p50 = (r.final.p50 * 100).toFixed(1)
  return {
    namesAction: text.toLowerCase().includes(ACTION_NAME[r.verdict.action].toLowerCase()) || text.toUpperCase().includes(r.verdict.action) || new RegExp(`${p50}%`).test(text),
    steps: a.doNext.length,
    everyItemSourced: [...a.findings, ...a.caveats, ...a.doNext].every((x: any) => !!x.source),
    concreteTest: a.doNext.some((s: any) => /\b\d+\b/.test(s.step) && /(day|week|people|users|households|customers|test)/i.test(s.step)),
    removed: a.dropped,
    overclaims: overclaim(text),
    simulatedCaveat: /simulat|model|fictional|synthetic/i.test(a.take),
    contextChars: ctxText.length,
  }
}

/** Usefulness checklist for the built-in plan (no AI). */
function scorePlan(idea: (typeof IDEAS)[number], r: EnsembleResult) {
  const p = plan({ ...idea.brief, market: idea.market }, r)
  return {
    headline: p.headline,
    goAt: p.test.goAt,
    stopBelow: p.test.stopBelow,
    marksValid: p.test.stopBelow >= 1 && p.test.stopBelow <= p.test.goAt && p.test.goAt <= p.test.people,
    namesWho: p.test.steps.some((s) => s.includes(idea.brief.targetUsers)),
    hasBlockerFix: p.blocks.length === 0 || !!p.priority,
    priceNote: p.priceNote ?? null,
  }
}

it.runIf(process.env.E2E_LIVE === '1')('three modes on three ideas, with live AI', async () => {
  const st = await fetch(BASE + '/api/status').then((r) => r.json())
  expect(st.ai, 'dev server needs OPENAI_API_KEY').toBe(true)
  const out: any[] = []
  for (const idea of IDEAS) {
    const brief = { ...idea.brief, market: idea.market }
    const market = simMarket(idea.market)
    const rows: any = { idea: idea.tag, modes: {}, aiRepeats: [], audits: {}, plans: {} }
    const runs: Partial<Record<RunMode, { r: EnsembleResult; rationale?: Record<string, string> }>> = {}

    runs.rule = { r: runEnsemble(cfg({ market })) }

    for (let rep = 1; rep <= REPEATS; rep++) {
      const ai = await post('/api/ai-assist', { brief, depth: 10, maxCalls: 4, facts: [] })
      expect(ai.status, JSON.stringify(ai.body)).toBe(200)
      const r = runEnsemble(cfg({ mode: 'ai', market, segmentAdjust: ai.body.segmentAdjust }))
      const vals = Object.values(ai.body.segmentAdjust as Record<string, Record<string, number>>).flatMap((a) => Object.values(a))
      rows.aiRepeats.push({ rep, p50: r.final.p50, action: r.verdict.action, aiAddsPts: ((r.final.p50 - runs.rule.r.final.p50) * 100), changed: vals.filter((v) => v !== 0).length, calls: ai.body.calls, rationale: ai.body.rationale })
      if (rep === 1) runs.ai = { r, rationale: ai.body.rationale }
      console.log(`${idea.tag} AI rep ${rep}: ${pct(r.final.p50)} ${r.verdict.action} (AI ${(r.final.p50 - runs.rule.r.final.p50) * 100 >= 0 ? '+' : ''}${((r.final.p50 - runs.rule.r.final.p50) * 100).toFixed(1)} pts, ${vals.filter((v) => v !== 0).length} changes)`)
    }

    const logs = generateLogs(WORLDS[1], 300, 1017 + IDEAS.indexOf(idea) * 101, idea.features)
    const report = reduceCustomerFile(toCsv(toStatusRows(logs, EXPORT_DAY).rows), 'customers.csv')
    runs.customer_data = { r: runEnsemble(cfg({ mode: 'customer_data', market, priors: report.priors })) }

    for (const [mode, { r, rationale }] of Object.entries(runs) as Array<[RunMode, { r: EnsembleResult; rationale?: Record<string, string> }]>) {
      rows.modes[mode] = { p10: r.final.p10, p50: r.final.p50, p90: r.final.p90, start: r.series[0].p50, action: r.verdict.action, topBlocker: [...r.drivers].sort((a, b) => a.impact - b.impact)[0]?.label }
      rows.plans[mode] = scorePlan(idea, r)
      const ctx = runContext(brief, r, [], undefined, rationale)
      const a = await post('/api/audit', { context: ctx })
      expect(a.status, JSON.stringify(a.body)).toBe(200)
      rows.audits[mode] = { ...scoreAudit(a.body, r, JSON.stringify(ctx)), take: a.body.take, steps: a.body.doNext.map((s: any) => `[${s.source}] ${s.step}`), blindSpots: a.body.blindSpots.map((b: any) => `[${b.area}] ${b.risk}`) }
      console.log(`${idea.tag} ${mode}: ${pct(r.final.p50)} ${r.verdict.action} | audit: ${a.body.doNext.length} steps, ${a.body.dropped.numbers} removed for numbers, overclaim ${rows.audits[mode].overclaims ?? 'none'}`)
    }
    out.push(rows)
  }
  mkdirSync('e2e/results', { recursive: true })
  writeFileSync('e2e/results/live-modes.json', JSON.stringify({ ranAt: new Date().toISOString(), repeats: REPEATS, results: out }, null, 2) + '\n')

  // Checks that must hold on every run.
  for (const row of out) {
    const effects = row.aiRepeats.map((x: any) => x.aiAddsPts)
    // The AI is told to be sceptical: across repeats it must not swing by more than 15 pts.
    expect(Math.max(...effects) - Math.min(...effects), `${row.idea}: AI effect varies too much`).toBeLessThanOrEqual(15)
    for (const m of Object.keys(row.audits)) {
      expect(row.audits[m].overclaims, `${row.idea} ${m}: audit overclaims`).toBeNull()
      expect(row.audits[m].everySuggestionCites, `${row.idea} ${m}: uncited suggestion kept`).toBe(true)
      expect(row.plans[m].marksValid, `${row.idea} ${m}: plan marks`).toBe(true)
    }
  }
}, 2_400_000)
