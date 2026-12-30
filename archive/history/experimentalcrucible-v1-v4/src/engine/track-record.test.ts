import { describe, expect, it } from 'vitest'
import { defaultSensitivity } from './drivers'
import { runEnsemble } from './simulate'
import { SAMPLE_BRIEF } from '@/hooks/use-workbench'
import { simMarket } from './market'
import { MIN_TESTS_TO_CALIBRATE, adjustRate, calibrate, callFor, insideRange, makeResult, resultProblem, resultsCsv } from './track-record'
import type { SavedRun, TestResult } from './types'

const result = runEnsemble({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: 42, sensitivity: defaultSensitivity(), market: simMarket(SAMPLE_BRIEF.market!) })
const run = (id = 'r1', over: Partial<SavedRun> = {}): SavedRun => ({ id, createdAt: '2026-12-15T00:00:00.000Z', brief: SAMPLE_BRIEF, result, ...over })

const fake = (predictedActive: number, active: number, offered = 40): TestResult => ({
  offered,
  active,
  source: 'warm',
  loggedAt: '2026-12-15T00:00:00.000Z',
  predicted: { people: 40, day: 14, expected: predictedActive, low: Math.max(0, predictedActive - 4), high: predictedActive + 4, goAt: 12, stopBelow: 6 },
  call: 'fix',
})

describe('logging a real test', () => {
  it('rejects counts that cannot be right', () => {
    expect(resultProblem({ offered: 0, active: 0, source: 'warm' })).toMatch(/offered/)
    expect(resultProblem({ offered: 40, active: 41, source: 'warm' })).toMatch(/More people active/)
    expect(resultProblem({ offered: 40, active: 3.5, source: 'warm' })).toMatch(/whole number/)
    expect(resultProblem({ offered: 40, active: 3, source: 'nope' as never })).toMatch(/where/)
    expect(resultProblem({ offered: 40, active: 3, source: 'warm' })).toBeUndefined()
  })

  it('freezes the saved run\'s own prediction and its marks next to the count', () => {
    const t = makeResult(run(), { offered: 40, active: 9, source: 'community', note: ' went ok ' }, new Date('2026-12-30T00:00:00Z'))
    expect(t.predicted.people).toBeGreaterThan(0)
    expect(t.predicted.low).toBeLessThanOrEqual(t.predicted.expected)
    expect(t.predicted.expected).toBeLessThanOrEqual(t.predicted.high)
    expect(t.note).toBe('went ok')
    expect(t.loggedAt).toBe('2026-12-30T00:00:00.000Z')
  })

  it('scales the go and stop marks to the people actually offered', () => {
    const p = { people: 40, goAt: 12, stopBelow: 6 }
    expect(callFor(12, 40, p)).toBe('go')
    expect(callFor(11, 40, p)).toBe('fix')
    expect(callFor(5, 40, p)).toBe('stop')
    // 30 people: marks are three quarters of the ones for 40 (9 and 4.5).
    expect(callFor(9, 30, p)).toBe('go')
    expect(callFor(8, 30, p)).toBe('fix')
    expect(callFor(4, 30, p)).toBe('stop')
  })
})

describe('track record', () => {
  it('shows the record but offers no correction under the minimum number of tests', () => {
    const few = Array.from({ length: MIN_TESTS_TO_CALIBRATE - 1 }, () => fake(10, 4))
    const c = calibrate(few)
    expect(c.ready).toBe(false)
    expect(c.shift).toBe(0)
    expect(c.bias).toBeLessThan(0)
    expect(adjustRate(0.25, c)).toBe(0.25)
  })

  it('pulls toward the real rate once there are enough tests, and by less than the full gap', () => {
    const many = Array.from({ length: MIN_TESTS_TO_CALIBRATE }, () => fake(10, 4))
    const c = calibrate(many)
    expect(c.ready).toBe(true)
    expect(c.shift).toBeLessThan(0)
    const moved = adjustRate(0.25, c)
    expect(moved).toBeLessThan(0.25)
    expect(moved).toBeGreaterThan(0.1)
  })

  it('counts a result inside the likely range as a hit', () => {
    expect(insideRange(fake(10, 12))).toBe(true)
    expect(insideRange(fake(10, 20))).toBe(false)
    expect(calibrate([fake(10, 12), fake(10, 20)]).hitRate).toBe(0.5)
  })

  it('exports CSV that a spreadsheet cannot run as a formula', () => {
    const t = { ...fake(10, 9), note: '=HYPERLINK("http://x")' }
    const csv = resultsCsv([run('a', { testResult: t })])
    expect(csv.split('\n')[0]).toContain('people_offered')
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`)
    expect(csv.split('\n').filter(Boolean)).toHaveLength(2)
  })
})
