import { ACTION_NAME } from './actions'
import { plan } from './advice'
import { BUYER_LABEL, DEFAULT_MARKET, currencyOf, fromUsd, isFree, money, monthlyUsd, referencePrice, referenceSource } from './market'
import type { Brief, EnsembleResult, Verdict } from './types'

/**
 * What the backtest covers, from backtest/cases.json and backtest/README.md. Fixed here so the
 * browser doesn't load the case file. Update both when cases are added.
 */
export const BACKTEST_COVERAGE = {
  cases: 34,
  freeConsumerApps: 30,
  paidConsumer: 4,
  businessBuyers: 0,
  committedCalls: 18,
  correct: 8,
  auc: 0.42,
  note: 'AUC 0.5 is chance. 8 or more right out of 18 happens by chance 76% of the time.',
} as const

const r1 = (v: number) => Math.round(v * 1000) / 10

/**
 * The same checks as plain sentences, for the report's AI write-up, which sees only lines of text.
 * Fixed wording, so the write-up can quote the numbers exactly.
 */
export function checkLines(brief: Brief, r: EnsembleResult): string[] {
  const c = runChecks(brief, r)
  const out: string[] = []
  if (c.price) out.push(`On day 30, ${c.day30.payingPct}% of simulated customers are paying and ${c.day30.usingPct}% are using it without paying.`)
  for (const s of (c.inputSwings ?? []).filter((x) => x.changesRecommendation).slice(0, 2))
    out.push(`If ${s.input === 'buyer' ? 'the buyer' : s.input} is ${s.to} instead of ${s.from}, ${s.day30ActivePct}% are active on day 30 and the action becomes “${s.recommendation}”.`)
  if (c.stability) {
    const others = Object.entries(c.stability.otherRecommendations).map(([k, n]) => `${n} say “${k}”`)
    out.push(`With the hand-set rates redrawn ${c.stability.redraws} times, ${c.stability.sameRecommendation} give the same action${others.length ? `; ${others.join(', ')}` : ''}.`)
  }
  if (c.price) {
    const t = c.price.timesThat
    const vs = t >= 0.9 && t <= 1.1 ? 'about the same as' : `${t} times`
    out.push(`The price is ${c.price.perBuyerPerMonth} a month per buyer, ${vs} ${c.price.comparedWith}.`)
  }
  if (c.suggestedTest.fitNote) out.push(`The plan’s test is ${c.suggestedTest.people} people in ${c.suggestedTest.days} days. ${c.suggestedTest.fitNote}`)
  if (!c.backtest.coversThisKind) out.push(`${c.backtest.thisKind} The backtest has ${c.backtest.cases} cases, ${c.backtest.freeConsumerApps} of them free consumer apps, and got ${c.backtest.correct} of ${c.backtest.committedCalls} calls right, which is chance level.`)
  return out
}

/**
 * The checks a careful reader runs before trusting a result, worked out by the rules so an AI
 * write-up can quote them instead of guessing: how many pay as well as use it, which guessed input
 * the result hangs on, how stable the action is, the price against what they pay today, whether the
 * suggested test is realistic, and whether the backtest covers this kind of idea.
 */
export function runChecks(brief: Brief, r: EnsembleResult) {
  const m = brief.market ?? DEFAULT_MARKET
  const last = r.series[r.series.length - 1]
  const c = currencyOf(m)
  const p = plan(brief, r)
  const base = r.changes?.base ?? r.final.p50
  const name = (v: Verdict) => ACTION_NAME[v]

  // Only the swings that move day-30 active by a point or more, or change the action: the rest are noise.
  const swings = (r.changes?.swings ?? [])
    .map((s) => ({ input: s.input, from: s.from, to: s.to, day30ActivePct: r1(s.p50), changePts: r1(s.p50 - base), recommendation: name(s.action), changesRecommendation: s.action !== r.verdict.action }))
    .filter((s) => s.changesRecommendation || Math.abs(s.changePts) >= 1)
    .sort((a, b) => Number(b.changesRecommendation) - Number(a.changesRecommendation) || Math.abs(b.changePts) - Math.abs(a.changePts))
    .slice(0, 5)

  const range = r.assumptionRange
  const free = isFree(m)
  const monthly = fromUsd(monthlyUsd(m), c)
  const ref = fromUsd(referencePrice(m), c)
  const business = m.buyer !== 'consumer'

  return {
    note: 'Worked out by the rules from this run. Quote these numbers as given.',
    day30: { usingPct: r1(last.shares.using), payingPct: r1(last.shares.paying), activePct: r1(r.final.p50), sameSeedsActivePct: r1(base) },
    payingNote: `${free ? 'Free: nobody is asked to pay.' : 'Paying is the share that pays on day 30. For a paid product it matters more than active.'} usingPct and payingPct average all simulated runs; activePct is the middle run, so they need not add up to it.`,
    // The guessed answers that the result depends on most, each tried on the same seeds.
    inputSwings: swings.length ? swings : undefined,
    stability: range
      ? {
          redraws: range.draws,
          sameRecommendation: range.actions[r.verdict.action] ?? 0,
          otherRecommendations: Object.fromEntries(
            (Object.entries(range.actions) as Array<[Verdict, number]>).filter(([v]) => v !== r.verdict.action).map(([v, n]) => [name(v), n]),
          ),
          rangePct: { low: r1(range.p10), high: r1(range.p90) },
          meaning: 'Every hand-set daily rate redrawn within its uncertainty. Close to half means the call is borderline.',
        }
      : undefined,
    price: free
      ? undefined
      : {
          perBuyerPerMonth: money(monthly, c),
          comparedWith: `${money(ref, c)} a month (${referenceSource(m)})`,
          timesThat: Math.round((monthly / Math.max(ref, 1e-9)) * 10) / 10,
          inUsd: `about ${money(monthlyUsd(m), 'USD')} a month`,
        },
    suggestedTest: {
      people: p.test.people,
      days: p.test.days,
      goAtOrAbove: p.test.goAt,
      buyer: BUYER_LABEL[m.buyer],
      fitNote: business
        ? 'Business buyer: check that this many buyers can really be reached in this many days. One buyer is a whole company, so a smaller test of committed pilots may fit better.'
        : undefined,
    },
    backtest: {
      ...BACKTEST_COVERAGE,
      // Only free consumer apps have enough cases; 4 paid consumer cases are too few to lean on.
      coversThisKind: !business && free,
      thisKind: business ? `${BUYER_LABEL[m.buyer]} buyer: the backtest has no business-buyer cases.` : free ? 'Free consumer app: most backtest cases are this kind.' : 'Paid consumer product: the backtest has only 4 such cases.',
    },
    mode: r.config.mode,
  }
}
