// Live: the AI second opinion on five different ideas, through the running dev server.
// Checks each audit has the new parts, quotes the rules' checks and invents no numbers.
// Needs `npm run dev` with OPENAI_API_KEY. Five strong-model calls.
// Run: npm run accuracy:audit   (writes e2e/results/audit-five.json)
import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ACTION_NAME } from '../../src/engine/actions'
import { defaultSensitivity } from '../../src/engine/drivers'
import { actionChanges } from '../../src/engine/levers'
import { BASE_SEED, simMarket, withPricing, type MarketInputs } from '../../src/engine/market'
import { runContext } from '../../src/engine/run-context'

/** A sentence that claims real demand. "Does not show that students will pay" is a caveat, not a claim. Same rule as live-modes.test.ts. */
const overclaim = (text: string) =>
  text.split(/(?<=[.!?])\s+/).find((s) => /\b(will (buy|pay|sign up)|proven demand|guaranteed)\b/i.test(s) && !/\b(not|no|never|doesn't|does not|isn't|cannot|can't|unproven|whether)\b|\b(needs?|has|have) to (show|prove)\b/i.test(s)) ?? null
import { runEnsemble } from '../../src/engine/simulate'
import type { Brief, RunConfig } from '../../src/engine/types'

const BASE = process.env.E2E_URL ?? 'http://localhost:4740'

const IDEAS: Array<{ tag: string; brief: Brief }> = [
  {
    tag: 'programs-b2b',
    brief: {
      ideaName: 'CrucibleFish for Programs',
      targetUsers: 'Program managers at startup accelerators, incubators and university venture programs in Singapore and Southeast Asia who run cohorts of 10 to 50 early-stage startups',
      coreOffer: 'A cohort dashboard where each startup publishes a prediction and a pass mark before running a 14-day test with real customers, then logs the real result.',
      currentWorkaround: 'Weekly founder check-ins, Google Sheets or Notion trackers filled in by hand, and demo-day pitch decks',
      region: 'Singapore and Southeast Asia',
      market: withPricing({ buyer: 'smb', pricePerMonth: 0, frequency: 'weekly', trustRisk: true, currency: 'SGD', currentSpend: 100, pain: 'medium', switching: 'some', channel: 'sales', trustKinds: ['data'] }, { model: 'per_seat', amount: 50, seats: 25 }),
    },
  },
  {
    tag: 'free-consumer-app',
    brief: {
      ideaName: 'StudyStreak',
      targetUsers: 'University students in Malaysia preparing for exams',
      coreOffer: 'A phone app that turns revision into daily streaks with friends, with short quizzes made from your own notes',
      currentWorkaround: 'Free flashcard apps, YouTube and study group chats',
      region: 'Malaysia',
      market: withPricing({ buyer: 'consumer', pricePerMonth: 0, frequency: 'daily', trustRisk: false, currency: 'MYR', pain: 'low', switching: 'easy', channel: 'paid' }, { model: 'freemium', amount: 4.9, freeKind: 'tier' }),
    },
  },
  {
    tag: 'marketplace',
    brief: {
      ideaName: 'TutorNear',
      targetUsers: 'Parents of primary school children in Jakarta who want an English or maths tutor near home',
      coreOffer: 'Book a vetted home tutor within 2 km, with reviews from other parents and a free first lesson',
      currentWorkaround: 'Asking in parent WhatsApp groups and tutoring agencies that charge a large placement fee',
      region: 'Jakarta, Indonesia',
      market: withPricing({ buyer: 'consumer', pricePerMonth: 0, frequency: 'weekly', trustRisk: true, currency: 'IDR', pain: 'high', switching: 'some', channel: 'community', trustKinds: ['children', 'home'], supply: { needed: 40, atStart: 10, readiness: 'some' } }, { model: 'commission', amount: 0, takeRate: 15, orderValue: 150000, feePaidBy: 'provider', perMonth: 4 }),
    },
  },
  {
    tag: 'dev-tool',
    brief: {
      ideaName: 'FlakeHunter',
      targetUsers: 'Engineering leads at software teams of 10 to 50 developers whose CI test suites fail at random',
      coreOffer: 'A GitHub app that reruns failed tests, marks the flaky ones and opens a ticket with the likely cause',
      currentWorkaround: 'Rerunning the pipeline by hand and muting tests that fail too often',
      region: 'Global',
      market: withPricing({ buyer: 'developer', pricePerMonth: 0, frequency: 'daily', trustRisk: true, currency: 'USD', pain: 'medium', switching: 'easy', channel: 'community', trustKinds: ['data'] }, { model: 'per_seat', amount: 9, seats: 20 }),
    },
  },
  {
    tag: 'paid-local-service',
    brief: {
      ideaName: 'HomeSwarm',
      targetUsers: 'Busy dual-income households in San Francisco apartments and houses who outsource cleaning and small chores',
      coreOffer: 'Book home-service robots like booking a ride: a self-driving van brings a swarm of robots to clean, do laundry and handle small fixes, on a monthly subscription',
      currentWorkaround: 'Hiring house cleaners and handymen through Handy, TaskRabbit, Thumbtack or word of mouth',
      region: 'San Francisco, California, USA',
      market: { buyer: 'consumer', pricePerMonth: 300, frequency: 'weekly', trustRisk: true, currentSpend: 300, trustKinds: ['home'] },
    },
  },
]

const cfg = (market: MarketInputs): RunConfig => ({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: simMarket(market) })
const JARGON = /\b(P50|P10|P90|median|seeds?|log-odds|pts)\b/

async function post(path: string, body: unknown) {
  for (let wait = 0; ; wait++) {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (r.status !== 429 || wait >= 6) return { status: r.status, body: await r.json() }
    await new Promise((res) => setTimeout(res, 60_000))
  }
}

it('writes a short, checked second opinion for five different ideas', async () => {
  const out: Record<string, unknown> = {}
  const rows: string[] = []
  await Promise.all(
    IDEAS.map(async ({ tag, brief }) => {
      const config = cfg(brief.market!)
      const base = runEnsemble(config)
      const r = { ...base, changes: actionChanges(config, base) }
      const ctx = runContext(brief, r)
      const res = await post('/api/audit', { context: ctx })
      expect(res.status, `${tag}: ${JSON.stringify(res.body)}`).toBe(200)
      const a = res.body
      const headline = [a.take, ...a.findings.map((x: any) => x.point), ...a.caveats.map((x: any) => x.point), ...a.doNext.map((s: any) => s.step)].join(' ')
      const all = [headline, ...a.findings.map((x: any) => x.detail), ...a.caveats.map((x: any) => x.detail)].join(' ')
      const score = {
        action: ACTION_NAME[r.verdict.action],
        p50: Math.round(r.final.p50 * 1000) / 10,
        findings: a.findings.length,
        caveats: a.caveats.length,
        steps: a.doNext.length,
        namesAction: all.includes(ACTION_NAME[r.verdict.action]),
        usesSwing: (ctx.checks.inputSwings ?? []).some((s) => all.includes(s.to)),
        usesStability: /\b\d+ of 24\b|\b24 (re)?draws?\b|redraw/i.test(all),
        backtestCaveat: !ctx.checks.backtest.coversThisKind ? /backtest/i.test(all) : null,
        jargonInHeadline: headline.match(JARGON)?.[0] ?? null,
        overclaim: overclaim(all),
        percentPassMark: a.doNext.map((s: any) => s.step).find((s: string) => /pass mark/i.test(s) && /\d+(\.\d+)?%/.test(s)) ?? null,
        // Items with numbers the run lacks are removed on the server; count them instead.
        removedForNumbers: a.dropped.numbers,
        everyItemSourced: [...a.findings, ...a.caveats, ...a.doNext].every((x: any) => !!x.source),
        words: all.split(/\s+/).length,
      }
      out[tag] = { score, audit: a }
      rows.push(`${tag}: ${JSON.stringify(score)}`)
    }),
  )
  mkdirSync('e2e/results', { recursive: true })
  writeFileSync('e2e/results/audit-five.json', JSON.stringify({ ranAt: new Date().toISOString(), results: out }, null, 2) + '\n')
  for (const r of rows.sort()) console.log(r)
  for (const [tag, v] of Object.entries(out) as Array<[string, any]>) {
    expect(v.score.findings, tag).toBeGreaterThanOrEqual(3)
    expect(v.score.steps, tag).toBeGreaterThanOrEqual(3)
    expect(v.score.namesAction, tag).toBe(true)
    expect(v.score.overclaim, tag).toBeNull()
    expect(v.score.percentPassMark, tag).toBeNull()
    expect(v.score.everyItemSourced, tag).toBe(true)
    if (v.score.backtestCaveat !== null) expect(v.score.backtestCaveat, tag).toBe(true)
  }
}, 600_000)

it('answers a Run Guide question in the same style for five ideas', async () => {
  const out: Record<string, unknown> = {}
  const rows: string[] = []
  await Promise.all(
    IDEAS.map(async ({ tag, brief }) => {
      const config = cfg(brief.market!)
      const base = runEnsemble(config)
      const r = { ...base, changes: actionChanges(config, base) }
      const ctx = runContext(brief, r)
      const g = await post('/api/guide', { question: 'How much should I trust this result?', asked: 0, context: ctx })
      expect(g.status, `${tag} guide: ${JSON.stringify(g.body)}`).toBe(200)
      const answer: string = g.body.answer
      const score = {
        guideWords: answer.split(/\s+/).length,
        guideUsesChecks: /redraw|\b\d+ of 24\b|backtest|paying|pay\b/i.test(answer),
        guideJargon: answer.match(JARGON)?.[0] ?? null,
        guideUnmatched: g.body.unmatched,
        overclaim: overclaim(answer),
      }
      out[tag] = { score, guide: answer }
      rows.push(`${tag}: ${JSON.stringify(score)}`)
    }),
  )
  mkdirSync('e2e/results', { recursive: true })
  writeFileSync('e2e/results/guide-five.json', JSON.stringify({ ranAt: new Date().toISOString(), results: out }, null, 2) + '\n')
  for (const r of rows.sort()) console.log(r)
  for (const [tag, v] of Object.entries(out) as Array<[string, any]>) {
    expect(v.score.guideWords, tag).toBeLessThanOrEqual(160)
    expect(v.score.guideUsesChecks, tag).toBe(true)
    expect(v.score.guideJargon, tag).toBeNull()
    expect(v.score.overclaim, tag).toBeNull()
    expect(v.score.guideUnmatched, tag).toEqual([])
  }
}, 600_000)