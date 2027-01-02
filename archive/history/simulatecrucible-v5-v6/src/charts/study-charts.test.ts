import { describe, expect, it } from 'vitest'
import { approveStudy, prepareStudy, runStudy, studyReport } from '../core/adaptive-study'
import { askJojoStudyPlan } from '../core/ask-jojo-study'
import type { RunRecord } from '../core/types'
import { availableCharts, buildChart, type BuildContext } from './build'
import { STUDY_CHARTS } from './study-charts'

const study = runStudy(approveStudy(prepareStudy(askJojoStudyPlan({ region: 'Philippines', profiles: 400, days: 30 }), 20261219), 'run_update'))
const run = { adaptiveStudy: study, result: { quick: false, changes: {} }, quant: { analogs: [] }, personas: [] } as unknown as RunRecord
const context = { validation: {} } as BuildContext

describe('customer behavior charts', () => {
  it('lists and builds all study charts from the completed journeys', () => {
    expect(availableCharts(run).filter(c => c.type.startsWith('study_')).map(c => c.type)).toEqual(STUDY_CHARTS)
    expect(availableCharts(run).some(c => c.type === 'fan' && c.ready)).toBe(true)
    for (const type of STUDY_CHARTS) {
      const chart = buildChart(run, { type }, context)
      expect(chart.table.rows.length).toBeGreaterThan(0)
      expect(JSON.stringify(chart.option)).not.toContain('NaN')
      expect(chart.badge).toBe('SIMULATED')
    }
  })

  it('uses the selected outcome and segment denominators', () => {
    const chart = buildChart(run, { type: 'study_segments', options: { metric: 'resolvedShare', field: 'relationship' } }, context)
    const groups = studyReport(study).results!.bySegment.find(s => s.field === 'relationship')!.groups
    expect(chart.table.rows.map(row => row[1])).toEqual(groups.map(g => g.metrics.find(m => m.id === 'resolvedShare')!.count))
    expect(chart.table.rows.map(row => row[2])).toEqual(groups.map(g => g.metrics.find(m => m.id === 'resolvedShare')!.denominator))
    expect(() => buildChart(run, { type: 'study_locations', options: { metric: 'unknown' } }, context)).toThrow(/Unknown study metric/)
  })

  it('keeps baseline charts available and handles incomplete studies', () => {
    const draft = { ...run, adaptiveStudy: prepareStudy(askJojoStudyPlan(), 7) }
    expect(availableCharts(draft).filter(c => c.type.startsWith('study_')).every(c => !c.ready)).toBe(true)
    expect(() => buildChart(draft, { type: 'study_metrics' }, context)).toThrow(/Complete/)
  })
})
