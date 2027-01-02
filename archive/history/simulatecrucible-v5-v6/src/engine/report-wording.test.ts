import { describe, expect, it } from 'vitest'
import { money } from './market'
import { nextSteps } from './next-steps'
import { defaultSensitivity } from './drivers'
import { BASE_SEED } from './market'
import { runEnsemble } from './simulate'
import { FIXTURE_BRIEF } from './test-brief'

describe('money', () => {
  it('keeps whole amounts whole and shows two decimals for a fraction', () => {
    expect(money(15)).toBe('$15')
    expect(money(7.5)).toBe('$7.50')
    expect(money(19.9)).toBe('$19.90')
    expect(money(1234.4)).toBe('$1,234')
  })
})

describe('nextSteps wording', () => {
  const r = runEnsemble({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: FIXTURE_BRIEF.market })
  const steps = nextSteps(FIXTURE_BRIEF, r)
  it('names drivers in plain words, never the technical label', () => {
    const text = steps.map((s) => `${s.test} ${s.signal}`).join(' ')
    expect(text).not.toMatch(/Workaround Gap|Switching Cost|Onboarding Friction|Core Value|Trust Blocker/)
    expect(steps[1].signal).toMatch(/^How many of the 10 raise \u201c.+\u201d without being asked$/)
  })
  it('does not use the statistics label P10', () => {
    expect(steps[0].threshold).toMatch(/the model's low case/)
    expect(steps.map((s) => s.threshold).join(' ')).not.toMatch(/P10/)
  })
})
