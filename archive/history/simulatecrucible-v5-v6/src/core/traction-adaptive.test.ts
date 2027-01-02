import { describe, expect, it } from 'vitest'
import { createTraction, summarizeTraction, type TractionBrief } from './traction'

const tutoring: TractionBrief = {
  ideaName: 'StudyBuddy',
  targetUsers: 'Senior high school students in Quezon City',
  geography: { scope: 'city', locations: ['Quezon City'], source: 'user assumption' },
  profileSize: 100,
  profileFields: ['age', 'schoolLevel', 'deviceAccess', 'studyHours', 'decisionMaker'],
  channelOptions: ['TikTok', 'school group', 'friend referral'],
  behaviorOptions: ['ignored', 'opened', 'started_trial', 'asked_question', 'shared_with_parent'],
  topicOptions: ['Math', 'Science', 'Exam preparation'],
}

describe('adaptive traction studies', () => {
  it('generates profiles from an idea brief instead of assuming Ask Jojo fields', () => {
    const study = createTraction(tutoring, 42)

    expect(study.brief).toEqual(tutoring)
    expect(study.profiles).toHaveLength(100)
    expect(study.profiles.every((profile) => profile.location === 'Quezon City')).toBe(true)
    expect(study.profiles.every((profile) => profile.attributes.schoolLevel)).toBe(true)
    expect(study.profiles.every((profile) => !('rooms' in profile.attributes))).toBe(true)
    expect(summarizeTraction(study).population.locations).toEqual([{ label: 'Quezon City', count: 100 }])
  })
})