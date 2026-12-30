import { describe, expect, it } from 'vitest'
import { approveStudy, compareStudies, prepareStudy, repeatStudy, runStudy, StudyPlanZ, studyReport } from './adaptive-study'
import { askJojoStudyPlan } from './ask-jojo-study'
import { intakeQuestions } from './adaptive-intake'

export const businessPlan = () => ({
  ideaName: 'ProcureFlow', target: 'Small company procurement leads',
  geography: { scope: 'city', locations: [{ name: 'Singapore', weight: 3 }, { name: 'Jurong', weight: 1 }] },
  populationBasis: { mode: 'assumptions', note: 'Illustrative buyer mix', sources: [] }, profileSize: 100,
  fields: [
    { key: 'teamSize', label: 'Team size', kind: 'number', min: 1, max: 20 },
    { key: 'role', label: 'Role', kind: 'category', options: [{ value: 'Owner', weight: 1 }, { value: 'Lead', weight: 1 }] },
  ],
  profileRules: [{ when: { field: 'teamSize', min: 10 }, field: 'role', value: 'Lead' }],
  segments: [{ field: 'teamSize', label: 'Team size', bands: [{ label: 'Small', max: 9 }, { label: 'Large', max: 20 }] }],
  channels: [{ value: 'Direct sales', weight: 1 }], surface: { type: 'sales', description: 'A product demonstration' },
  window: { label: '30-day evaluation', days: 30 }, start: 'exposed',
  nodes: [
    { id: 'exposed', label: 'Received outreach', edges: [
      { to: 'demo', weight: 1, modifiers: [{ when: { field: 'role', equals: 'Lead' }, multiplier: 4 }] },
      { to: 'ignored', weight: 2, reason: 'Other priorities may take precedence.' },
    ] },
    { id: 'demo', label: 'Requested demo', delayDays: 7, edges: [{ to: 'purchase', weight: 1 }] },
    { id: 'purchase', label: 'Completed procurement', terminal: true, delayDays: 28 },
    { id: 'ignored', label: 'Ignored', terminal: true },
  ],
  metrics: [{ id: 'demoShare', label: 'Requested a demo', event: 'demo', denominator: 'all' },
    { id: 'purchaseShare', label: 'Purchased among demo requests', event: 'purchase', denominator: 'demo' }],
})

describe('adaptive studies', () => {
  it('measures variation across seeds without changing the primary sample', () => {
    const draft = prepareStudy(businessPlan(), 17)
    expect(() => repeatStudy(draft)).toThrow(/complete/i)
    const study = runStudy(approveStudy(draft))
    const repeated = repeatStudy(study, 4)
    expect(repeated.profiles).toBe(study.profiles)
    expect(repeated.journeys).toBe(study.journeys)
    expect(repeated.repeatability?.seeds).toHaveLength(4)
    expect(repeated.repeatability?.matchesPrimary).toBe(true)
    expect(new Set(repeated.repeatability?.seeds).size).toBe(4)
    expect(repeated.repeatability?.metrics.every(m => m.mean !== null && m.mean >= 0 && m.mean <= 1)).toBe(true)
    expect(repeatStudy(study, 4).repeatability).toEqual(repeated.repeatability)
    expect(studyReport(repeated).repeatability).toEqual(repeated.repeatability)
  })
  it('generates reproducible typed profiles with the requested geography and rules', () => {
    const a = prepareStudy(businessPlan(), 17)
    expect(a).toEqual(prepareStudy(businessPlan(), 17))
    expect(a.profiles.filter(p => p.location === 'Singapore')).toHaveLength(75)
    expect(a.profiles.filter(p => Number(p.attributes.teamSize) >= 10).every(p => p.attributes.role === 'Lead')).toBe(true)
    expect(a.profiles.every(p => p.channel === 'Direct sales')).toBe(true)
    expect(studyReport(a).results).toBeNull()
  })

  it('requires approval and calculates counts, denominators, segments and time limits', () => {
    const draft = prepareStudy(businessPlan(), 17)
    expect(() => runStudy(draft)).toThrow(/approve/i)
    const done = runStudy(approveStudy(draft))
    expect(done.journeys).toHaveLength(100)
    expect(done).toEqual(runStudy(approveStudy(draft)))
    expect(runStudy(done)).toEqual(done)
    const report = studyReport(done).results!
    expect(report.metrics[0].denominator).toBe(100)
    expect(report.metrics[0].count).toBeGreaterThan(0)
    expect(report.metrics[1]).toMatchObject({ count: 0, denominator: report.metrics[0].count, share: 0 })
    expect(report.windowEnded).toBe(report.metrics[0].count)
    expect(report.byLocation.reduce((s, g) => s + g.count, 0)).toBe(100)
    expect(report.bySegment[0].groups.reduce((s, g) => s + g.count, 0)).toBe(100)
  })

  it('rejects invalid graphs, fields, sources and metrics', () => {
    const cycle = StudyPlanZ.parse(businessPlan())
    cycle.nodes[1].edges[0].to = 'exposed'
    expect(() => prepareStudy(cycle, 1)).toThrow(/cycles/i)
    const badField = StudyPlanZ.parse(businessPlan())
    badField.profileRules[0].field = 'missing'
    expect(() => prepareStudy(badField, 1)).toThrow(/field/i)
    const source = StudyPlanZ.parse(businessPlan())
    source.populationBasis.mode = 'source_informed'
    expect(() => prepareStudy(source, 1)).toThrow(/cited/i)
    const metric = StudyPlanZ.parse(businessPlan())
    metric.metrics[0].event = 'missing'
    expect(() => prepareStudy(metric, 1)).toThrow(/metric/i)
    expect(() => prepareStudy(businessPlan(), -1)).toThrow(/seed/i)
  })

  it('captures Ask Jojo topics and includes ignored profiles in the denominator', () => {
    const done = runStudy(approveStudy(prepareStudy(askJojoStudyPlan(), 20261218), 'run_update'))
    const report = studyReport(done).results!
    expect(done.approval).toBe('run_update')
    expect(report.metrics[0].denominator).toBe(100)
    expect(report.events.find(e => e.id === 'ignored')!.count).toBeGreaterThan(0)
    expect(done.journeys.filter(j => j.topic).every(j => Boolean(j.question))).toBe(true)
    expect(report.topics.reduce((sum, t) => sum + t.count, 0)).toBe(done.journeys.filter(j => j.topic).length)
    expect(done.journeys.filter(j => j.topic).every(j => j.topic === done.profiles[j.profileId - 1].attributes.requestType)).toBe(true)
  })

  it('asks only missing questions and remembers declined answers', () => {
    const q = intakeQuestions({ idea: 'ProcureFlow', kind: 'business', facts: { target: 'Teams', offer: 'Purchase tracking' }, declined: ['geography'] })
    expect(q.questions.map(x => x.id)).toContain('buyingProcess')
    expect(q.questions.some(x => ['target', 'offer', 'geography'].includes(x.id))).toBe(false)
    expect(q.questions.length).toBeLessThanOrEqual(4)
  })

  it('compares matching metrics and flags changed definitions', () => {
    const a = runStudy(approveStudy(prepareStudy(businessPlan(), 12)))
    const changed = StudyPlanZ.parse(businessPlan())
    changed.nodes[0].edges[0].weight = 20
    changed.metrics[1].denominator = 'all'
    const b = runStudy(approveStudy(prepareStudy(changed, 12)))
    const comparison = compareStudies(a, b)
    expect(comparison[0].sameDefinition).toBe(true)
    expect(comparison[0].changePoints).toBeGreaterThan(0)
    expect(comparison[1]).toMatchObject({ sameDefinition: false, changePoints: null })
    expect(() => compareStudies(a, prepareStudy(businessPlan(), 12))).toThrow(/complete/i)
  })

  it('supports population-scale studies up to 25,000 profiles with fast reporting and repeatability', () => {
    const plan = { ...businessPlan(), profileSize: 25000 }
    const done = repeatStudy(runStudy(approveStudy(prepareStudy(plan, 2027))), 3)
    const report = studyReport(done)
    expect(report.population.size).toBe(25000)
    expect(report.checks.every(c => c.passed)).toBe(true)
    expect(done.repeatability?.matchesPrimary).toBe(true)
    expect(done.repeatability?.metrics[0].runs).toBe(3)
  })
})
