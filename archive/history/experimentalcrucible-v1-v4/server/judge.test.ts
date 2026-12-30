import { beforeEach, describe, expect, it, vi } from 'vitest'
import { JUDGE_LIMITS, checkJudge, judge, resetRateLimits } from './handlers'
import { handle, type Deps } from './http'

const brief = {
  ideaName: 'Meal kit for night-shift nurses',
  targetUsers: 'Hospital nurses on night shifts; contact ann@example.com',
  coreOffer: 'Weekly delivered meal kits priced at 40 per box',
  currentWorkaround: 'Vending machines and takeaway',
  market: { buyer: 'consumer', pricePerMonth: 160, frequency: 'weekly', trustRisk: false, pain: 'medium', reference: { unitEconomics: 'thin' } },
}

const reply = {
  answers: {
    pain: { value: 'high', why: 'Night shifts leave no time to cook.' },
    competition: { value: 'strong', why: 'Large meal-kit firms deliver nationwide.' },
    unitEconomics: { value: 'thin', why: 'Delivery and food are most of each box.' },
    regulation: { value: 'some', why: 'Food handling rules apply.' },
    subsidy: { value: false, why: 'Not stated.' },
  },
  verdict: 'weak',
  take: 'Likely to struggle against large meal-kit firms. Margins per box decide it.',
  forIt: ['A clear, reachable group', 'The market grows 37% a year'],
  against: ['Thin margins after delivery'],
  mustBeTrue: ['Nurses reorder every week', 'a', 'b', 'c'],
  comparables: [{ name: 'A national meal-kit service', outcome: 'mixed', similarity: 'Same box model, broader customers.' }],
}

function deps(content: unknown): Deps & { bodies: string[] } {
  const bodies: string[] = []
  const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ''))
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 })
  })
  return { fetch: f as unknown as typeof fetch, env: { OPENAI_API_KEY: 'sk-1' }, now: () => new Date('2026-12-14T00:00:00Z'), bodies }
}

const post = (body: unknown) => new Request('http://x/api/judge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('/api/judge', () => {
  beforeEach(() => resetRateLimits())

  it('returns coded answers and its own read, redacted and capped', async () => {
    const d = deps(reply)
    const res = await handle((r) => judge(r, d))(post({ brief }))
    expect(res.status).toBe(200)
    const out = await res.json()
    expect(out.answers.competition.value).toBe('strong')
    expect(out.verdict).toBe('weak')
    expect(out.mustBeTrue).toHaveLength(JUDGE_LIMITS.listItems)
    // A growth rate the brief doesn't contain is removed.
    expect(out.forIt).toEqual(['A clear, reachable group'])
    expect(out.dropped).toBe(1)
    expect(d.bodies[0]).not.toContain('ann@example.com')
    // The founder's own idea-check answers reach the model so it doesn't contradict them.
    expect(d.bodies[0]).toContain('FOUNDER_REFERENCE_ANSWERS')
    expect(d.bodies[0]).toContain('thin')
  })

  it('falls back to safe values on junk', () => {
    const out = checkJudge({ verdict: 'amazing', answers: { pain: { value: 'extreme' } }, comparables: [{ outcome: 'won' }] }, '', 0)
    expect(out.verdict).toBe('tossup')
    expect(out.answers.pain.value).toBe('medium')
    expect(out.answers.unitEconomics.value).toBe('unknown')
    expect(out.comparables).toEqual([])
  })

  it('needs an API key', async () => {
    const d = { ...deps(reply), env: {} }
    const res = await handle((r) => judge(r, d))(post({ brief }))
    expect(res.status).toBe(400)
  })
})
