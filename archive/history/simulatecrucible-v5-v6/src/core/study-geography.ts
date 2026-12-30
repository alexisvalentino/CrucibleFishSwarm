import type { Brief } from '../engine/types'
import type { StudyPlan } from './adaptive-study'

const normalizePlace = (place: string) => place.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

/** Check explicit choices and flag geographic relationships that need human review. */
export function reviewStudyGeography(brief: Pick<Brief, 'region' | 'geographyScope'>, geography: StudyPlan['geography']) {
  const place = brief.region?.trim()
  const scope = brief.geographyScope
  const issues: string[] = []
  const notes: string[] = []
  if (scope && scope !== 'unspecified' && scope !== geography.scope)
    issues.push(`The study scope (${geography.scope}) differs from the brief scope (${scope}).`)
  if (place && geography.place && normalizePlace(place) !== normalizePlace(geography.place))
    issues.push(`The study place (${geography.place}) differs from the brief place (${place}).`)
  if (!scope || scope === 'unspecified') notes.push('The brief has no recorded scope. The study uses ' + geography.scope + ' scope.')
  if (!place && scope !== 'global') notes.push('Confirm the launch place in the brief.')
  if (place && !geography.place) notes.push('Record the selected place in the study geography.')
  if (place && geography.locations.some(l => normalizePlace(l.name) !== normalizePlace(place)))
    notes.push('Confirm that every modeled location is within the selected place and that its weight is appropriate.')
  return { status: issues.length ? 'mismatch' as const : notes.length ? 'review' as const : 'aligned' as const, issues, notes }
}

export function assertStudyGeography(brief: Pick<Brief, 'region' | 'geographyScope'>, geography: StudyPlan['geography']) {
  const review = reviewStudyGeography(brief, geography)
  if (review.issues.length) throw new Error(review.issues.join(' '))
  return review
}
