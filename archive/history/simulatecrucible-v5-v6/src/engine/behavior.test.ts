import { describe, expect, it } from 'vitest'
import { behaviorReport } from './behavior'
import type { SingleRun } from './types'

const run = (overrides: Partial<SingleRun> = {}): SingleRun => ({
  seed: 1,
  counts: [
    [6, 2, 1, 0, 0, 1, 0],
    [4, 2, 1, 1, 0, 1, 1],
    [3, 2, 1, 1, 1, 1, 1],
  ],
  conversions: [0, 1, 1],
  churn: [0, 0, 1],
  womMoves: [0, 1, 0],
  segments: {
    'Core Urban': { n: 3, active: 1, initialActive: 0 },
    'Power User': { n: 3, active: 1, initialActive: 1 },
    Budget: { n: 2, active: 0, initialActive: 0 },
    'Late Majority': { n: 2, active: 1, initialActive: 0 },
  },
  ...overrides,
})

describe('behaviorReport', () => {
  it('describes the customer path at a requested horizon instead of calling it retention', () => {
    const report = behaviorReport([run()], 2, 10)

    expect(report.population).toBe(10)
    expect(report.reached).toBe(7)
    expect(report.tried).toBe(5)
    expect(report.active).toBe(2)
    expect(report.stoppedOrLeft).toBe(2)
    expect(report.reachedShare).toBeCloseTo(0.7)
    expect(report.activeAmongReached).toBeCloseTo(2 / 7)
    expect(report.definitions.active).toContain('using or paying')
  })

  it('keeps the report stable across several seeded runs by averaging counts', () => {
    const report = behaviorReport([run(), run({ counts: run().counts.map((row) => [...row]) })], 1, 10)

    expect(report.horizon).toBe(1)
    expect(report.reached).toBe(6)
    expect(report.tried).toBe(4)
    expect(report.active).toBe(1)
  })
})