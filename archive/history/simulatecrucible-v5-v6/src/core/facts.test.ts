import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from './service'
import { buildFacts, checkAnswer, classify, retrieve } from './facts'
import type { Persona } from './types'

const REF = path.resolve(import.meta.dirname, '../../data/reference/cases.json')
const BRIEF = {
  title: 'Test', mode: 'existing_initiative',
  brief: { ideaName: 'Bot', targetUsers: 'Appliance owners', coreOffer: 'A support bot that books visits and tracks tickets.', currentWorkaround: 'Hotline', region: 'Philippines' },
  answers: { buyer: 'consumer', frequency: 'rarely', trustKinds: ['data'], free: true },
  settings: { seeds: 3, profiles: 100, days: 30 },
}

function persona(id: number, over: Partial<Persona> = {}): Persona {
  const arch = id <= 15 ? 'HAIR_ON_FIRE_POWER_USER' : id <= 50 ? 'PRAGMATIC_URBAN_MAINSTREAM' : id <= 70 ? 'SKEPTICAL_INCUMBENT_LOYALIST' : id <= 90 ? 'PRICE_SENSITIVE_FREE_RIDER' : 'B2B_SUPPLY_SIDE_PARTNER'
  return {
    id, name: `Person ${id}`, age: 30 + (id % 30), locationCity: 'Quezon City', occupation: 'Teacher', monthlyDisposableBudgetLocal: 'PHP 8,000', archetype: arch as Persona['archetype'],
    socialInfluenceRole: 'SILENT_LURKER', specificIdentityContext: 'Owns a Carrier aircon.', incumbentToolsUsed: ['Hotline'],
    round1Day1Action: 'ADOPT_PASSIVELY', round1ReactionNote: 'Tried it.', round2Day14Action: id % 2 ? 'ADOPT_PASSIVELY' : 'BOUNCE_IMMEDIATELY', round2SocialContagionNote: 'No thread.',
    round3Day30Action: id % 2 ? 'ADOPT_PASSIVELY' : 'POST_FRICTION_COMPLAINT', round3Day30ReactionNote: 'ok', episodicMemoryLog: ['d1', 'd14', 'd30'], favoriteFeature: 'Service booking', mostHatedFeature: 'Serial number up front',
    willingnessToPayMonthlyUsdDay14: 0, willingnessToPayMonthlyUsdDay30: 0, finalLifecycleStatus: id % 2 ? 'FREE_ACTIVE_DATA_CONTRIBUTOR' : 'CHURNED_PERMANENTLY', ...over,
  }
}

function setup() {
  const svc = new RunService(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-f-')), REF)
  const r = svc.create(BRIEF)
  svc.addPersonas(r.id, Array.from({ length: 100 }, (_, i) => persona(i + 1)))
  const run = svc.get(r.id)!
  return { svc, run, facts: buildFacts(run) }
}

describe('personas', () => {
  it('rejects a paid action on a free product and an active action with a churned status', () => {
    const svc = new RunService(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-p-')), REF)
    const r = svc.create(BRIEF)
    const bad = [persona(1, { round3Day30Action: 'CONVERT_TO_PAID' }), persona(2, { finalLifecycleStatus: 'CHURNED_PERMANENTLY', round3Day30Action: 'ADOPT_PASSIVELY' }), persona(3, { archetype: 'PRICE_SENSITIVE_FREE_RIDER' })]
    const out = svc.addPersonas(r.id, bad)
    expect(out.added).toBe(0)
    expect(out.errors.join(' ')).toMatch(/free/)
    expect(out.errors.join(' ')).toMatch(/churned/)
    expect(out.errors.join(' ')).toMatch(/archetype must be/)
  })
})

describe('retrieval and intent', () => {
  it('finds the persona asked for by number', () => {
    const { facts } = setup()
    expect(retrieve(facts, 'why did customer #42 stop?')[0].id).toBe('persona.42')
  })
  it('finds the simulation fact for a result question', () => {
    const { facts } = setup()
    expect(retrieve(facts, 'what is the day 30 active share?').map((f) => f.id)).toContain('sim.p50')
  })
  it('treats next-step questions as advice, run questions as answers, and world questions as outside', () => {
    const { facts } = setup()
    expect(classify('what should I do next?', retrieve(facts, 'what should I do next?'))).toBe('advice')
    expect(classify('why do customers churn?', retrieve(facts, 'why do customers churn?'))).toBe('answer')
    expect(classify('who won the 2022 world cup', retrieve(facts, 'who won the 2022 world cup'))).toBe('outside')
    expect(classify('what is the population of Cebu', retrieve(facts, 'what is the population of Cebu'))).toBe('outside')
  })
})

describe('answer checker', () => {
  it('accepts an answer whose numbers are in the cited facts', () => {
    const { facts } = setup()
    const sim = facts.find((f) => f.id === 'sim.p50')!
    const n = sim.text.match(/(\d+(?:\.\d+)?)%/)![0]
    expect(checkAnswer(`The day-30 active share is ${n}.`, ['sim.p50'], facts, 'answer').ok).toBe(true)
  })
  it('rejects an invented number', () => {
    const { facts } = setup()
    const r = checkAnswer('The day-30 active share is 73.4%.', ['sim.p50'], facts, 'answer')
    expect(r.ok).toBe(false)
    expect(r.problems.join(' ')).toMatch(/73\.4/)
  })
  it('rejects unknown ids and missing citations', () => {
    const { facts } = setup()
    expect(checkAnswer('Fine.', ['nope.1'], facts, 'answer').ok).toBe(false)
    expect(checkAnswer('Fine.', [], facts, 'answer').ok).toBe(false)
  })
  it('requires advice to say it is advice', () => {
    const { facts } = setup()
    expect(checkAnswer('Cut the serial number prompt.', ['churn.0'], facts, 'advice').ok).toBe(false)
    expect(checkAnswer('I recommend cutting the serial number prompt.', ['churn.0'], facts, 'advice').ok).toBe(true)
  })
})

describe('facts', () => {
  it('has one fact per customer and none with an unfilled placeholder', () => {
    const { facts } = setup()
    expect(facts.filter((f) => f.id.startsWith('persona.'))).toHaveLength(100)
    expect(facts.some((f) => /undefined|NaN|\[object/.test(f.text))).toBe(false)
  })
})

