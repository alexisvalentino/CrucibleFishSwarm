import { expect, it } from 'vitest'
import { createTraction, approveTraction, addJourneys, summarizeTraction } from './traction'

const ignore = { profileId: 1, channel: 'Viber group', outcome: 'ignored', why: 'Already has a trusted technician.' }
const ask = { profileId: 2, channel: 'Referral', outcome: 'asked', route: 'chat', understood: true, topic: 'Plumbing', question: 'Who should look at a recurring leak?', shared: ['Symptoms'], why: 'Wants a second opinion before calling a plumber.' }

it('creates a reproducible, reviewable 100-person cohort without outcomes', () => {
  const study = createTraction(100, 7)
  expect(study.profiles).toEqual(createTraction(100, 7).profiles)
  expect(study.profiles).toHaveLength(100)
  expect(new Set(study.profiles.map(p => p.location)).size).toBeGreaterThan(10)
  expect(study.profiles.every(p => Number(p.attributes.rooms) >= 1 && Number(p.attributes.properties) >= 1 && Number(p.attributes.monthlyNeeds) >= 2)).toBe(true)
  expect(summarizeTraction(study).results).toBeNull()
  expect(() => createTraction(99, 7)).toThrow()
})

it('gates journeys on approval and reports only once every profile has a journey', () => {
  const draft = createTraction(100, 7)
  expect(() => addJourneys(draft, [ignore])).toThrow(/approve/i)
  const study = approveTraction(draft)
  expect(() => addJourneys(study, [{ ...ignore, profileId: 101 }])).toThrow(/profile/i)
  expect(() => addJourneys(study, [ignore, ignore])).toThrow(/duplicate/i)
  expect(() => addJourneys(study, [{ ...ask, question: undefined }])).toThrow()
  const partial = addJourneys(study, [ignore, ask])
  expect(summarizeTraction(partial).results).toBeNull()
  const complete = addJourneys(partial, Array.from({ length: 98 }, (_, i) => ({ ...ignore, profileId: i + 3 })))
  expect(summarizeTraction(complete).results).toMatchObject({ exposed: 100, opened: 1, asked: 1, topics: [{ label: 'Plumbing', count: 1 }] })
  expect(() => addJourneys(complete, [ignore])).toThrow(/duplicate/i)
})