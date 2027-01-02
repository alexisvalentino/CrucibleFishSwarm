import { describe, expect, it } from 'vitest'
import { intakeQuestions } from './adaptive-intake'
import { assertStudyGeography, reviewStudyGeography } from './study-geography'

describe('geographic intake and study review', () => {
  it('asks about mode, website, place and scope early and respects answers or declines', () => {
    const input = { idea: 'Home repair booking', kind: 'service', facts: {} }
    expect(intakeQuestions(input).questions.map(q => q.id)).toEqual(['mode', 'websiteUrl', 'target', 'geography'])
    const afterContext = intakeQuestions({ ...input, facts: { mode: 'new_startup', websiteUrl: 'none' } })
    expect(afterContext.questions.map(q => q.id).slice(0, 3)).toEqual(['target', 'geography', 'offer'])
    const city = intakeQuestions({ ...input, facts: { geography: 'Quezon City' } })
    expect(city.questions.some(q => q.id === 'geographyScope')).toBe(false)
    const ambiguous = intakeQuestions({ ...input, facts: { geography: 'Cebu' } })
    expect(ambiguous.questions.map(q => q.id)).toContain('geographyScope')
    const declined = intakeQuestions({ ...input, declined: ['geography'] })
    expect(declined.questions.some(q => q.id.startsWith('geography'))).toBe(false)
    const global = intakeQuestions({ ...input, facts: { geographyScope: 'global' } })
    expect(global.questions.some(q => q.id.startsWith('geography'))).toBe(false)
  })

  it('rejects explicit conflicts and flags unverified subareas for review', () => {
    const brief = { region: 'Quezon City', geographyScope: 'city' as const }
    const area = { scope: 'city' as const, place: 'Quezon City', locations: [{ name: 'Quezon City', weight: 1 }] }
    expect(assertStudyGeography(brief, area).status).toBe('aligned')
    expect(() => assertStudyGeography(brief, { ...area, scope: 'region' })).toThrow(/scope/)
    expect(() => assertStudyGeography(brief, { ...area, place: 'Manila' })).toThrow(/place/)
    expect(reviewStudyGeography(brief, { ...area, locations: [{ name: 'District 1', weight: 1 }] }).status).toBe('review')
  })
})
