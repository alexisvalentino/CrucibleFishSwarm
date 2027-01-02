import { describe, expect, it } from 'vitest'
import { askJojoStudyPlan } from './ask-jojo-study'
import { approveStudy, prepareStudy, runStudy, studyReport, StudyPlanZ } from './adaptive-study'

describe('Ask Jojo population', () => {
  it('builds a reproducible targeted household sample and reports all denominators', () => {
    const plan = askJojoStudyPlan({ region: 'Philippines', scope: 'country', profiles: 400 })
    const draft = prepareStudy(plan, 20261219)
    expect(plan.geography.locations).toHaveLength(18)
    expect(prepareStudy(plan, 20261219)).toEqual(draft)
    for (const p of draft.profiles) {
      expect(p.attributes.totalRooms).toBe(Number(p.attributes.sleepingRooms) + Number(p.attributes.otherRooms))
      expect(p.attributes.homeowner).toBe(['Own house and lot', 'Own house on other land'].includes(String(p.attributes.tenure)))
      if (p.attributes.relationship === 'Prospective customer') expect(p.attributes.requestType).toBe('Product inquiry')
    }
    const report = studyReport(runStudy(approveStudy(draft)))
    expect(report.checks.every(c => c.passed)).toBe(true)
    expect(report.population.locations.reduce((n, g) => n + g.count, 0)).toBe(400)
    expect(report.population.locations.reduce((n, g) => n + (g.members ?? 0), 0)).toBe(report.population.members)
    expect(report.population.properties.reduce((n, g) => n + (g.members ?? 0), 0)).toBe(report.population.members)
    expect(report.population.cohorts[0].count).toBeGreaterThan(200)
    expect(report.population.cohorts[0].metrics[0].denominator).toBe(report.population.cohorts[0].count)
    expect(report.results?.metrics[0].denominator).toBe(400)
    expect(report.results?.byLocation.reduce((n, g) => n + g.count, 0)).toBe(400)
  })

  it('uses the selected place and avoids applying national statistics to a hyperlocal area', () => {
    const city = askJojoStudyPlan({ region: 'Quezon City', scope: 'city' })
    expect(city.geography).toEqual({ scope: 'city', place: 'Quezon City', locations: [{ name: 'Quezon City', weight: 1 }] })
    expect(city.populationBasis.mode).toBe('source_informed')
    const region = askJojoStudyPlan({ region: 'Region IV-A', scope: 'region' })
    expect(region.populationBasis.mode).toBe('source_informed')
    const barmm = askJojoStudyPlan({ region: 'BARMM', scope: 'region' })
    const sizeMix = barmm.populationMixes!.find(m => m.field === 'householdSize')!
    const total = sizeMix.values.reduce((n, v) => n + v.weight, 0)
    expect(sizeMix.values.reduce((n, v) => n + Number(v.value) * v.weight, 0) / total).toBeCloseTo(4.9, 5)
    const local = askJojoStudyPlan({ region: 'Barangay San Isidro', scope: 'hyperlocal' })
    expect(local.geography.scope).toBe('hyperlocal')
    expect(local.geography.locations[0].name).toBe('Barangay San Isidro')
    expect(local.populationBasis.mode).toBe('assumptions')
    expect(local.populationBasis.sources).toHaveLength(0)
    expect(askJojoStudyPlan({ region: '', scope: 'unspecified' }).populationBasis.mode).toBe('assumptions')
  })

  it('supports other ideas with their own fields and validates derived values', () => {
    const plan = askJojoStudyPlan()
    const invalid = structuredClone(plan)
    invalid.derivedSums![0].inputs = ['householdSize', 'missing']
    expect(StudyPlanZ.safeParse(invalid).success).toBe(false)
    const badMix = structuredClone(plan)
    badMix.populationMixes![0].values[0].value = 'invalid'
    expect(StudyPlanZ.safeParse(badMix).success).toBe(false)
  })
})
