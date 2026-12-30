import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from '../core/service'
import { computeValidation } from '../quant/validation'
import { buildChart, availableCharts, parseSpec } from './build'
import { CHART_TYPES } from './spec'
import { isStudyChart } from './study-charts'
import type { Persona } from '../core/types'

const REF = path.resolve(import.meta.dirname, '../../data/reference/cases.json')
const BRIEF = {
  title: 'Chart test', mode: 'existing_initiative',
  brief: { ideaName: 'Bot', targetUsers: 'Appliance owners', coreOffer: 'A support bot that books visits and tracks tickets.', currentWorkaround: 'Hotline', region: 'Philippines' },
  answers: { buyer: 'consumer', frequency: 'rarely', trustKinds: ['data'], free: true },
  settings: { seeds: 4, profiles: 100, days: 30 },
}
const ARCH = (id: number) => (id <= 15 ? 'HAIR_ON_FIRE_POWER_USER' : id <= 50 ? 'PRAGMATIC_URBAN_MAINSTREAM' : id <= 70 ? 'SKEPTICAL_INCUMBENT_LOYALIST' : id <= 90 ? 'PRICE_SENSITIVE_FREE_RIDER' : 'B2B_SUPPLY_SIDE_PARTNER') as Persona['archetype']
const persona = (id: number): Persona => ({
  id, name: `Person ${id}`, age: 22 + (id % 40), locationCity: ['Quezon City', 'Cebu City', 'Davao City', 'Iloilo City'][id % 4], occupation: 'Teacher', monthlyDisposableBudgetLocal: 'PHP 8,000', archetype: ARCH(id),
  socialInfluenceRole: 'SILENT_LURKER', specificIdentityContext: 'Owns an aircon.', incumbentToolsUsed: ['Hotline'],
  round1Day1Action: id % 3 ? 'ADOPT_PASSIVELY' : 'BOUNCE_IMMEDIATELY', round1ReactionNote: 'x', round2Day14Action: id % 2 ? 'ADOPT_PASSIVELY' : 'POST_FRICTION_COMPLAINT', round2SocialContagionNote: 'x',
  round3Day30Action: id % 2 ? 'ADOPT_PASSIVELY' : 'INFLUENCED_TO_CHURN', round3Day30ReactionNote: 'x', episodicMemoryLog: ['a', 'b', 'c'],
  favoriteFeature: id % 2 ? 'Booking' : 'Q&A', mostHatedFeature: ['Serial number up front', 'Address and phone', 'Wrong answer'][id % 3],
  willingnessToPayMonthlyUsdDay14: 0, willingnessToPayMonthlyUsdDay30: 0, finalLifecycleStatus: id % 2 ? 'FREE_ACTIVE_DATA_CONTRIBUTOR' : 'CHURNED_PERMANENTLY',
})

describe('charts', () => {
  const svc = new RunService(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-c-')), REF)
  const created = svc.create(BRIEF)
  svc.addPersonas(created.id, Array.from({ length: 100 }, (_, i) => persona(i + 1)))
  const run = svc.get(created.id)!
  const validation = computeValidation(svc.referenceCases, 4)

  for (const t of CHART_TYPES.filter(t => !isStudyChart(t))) {
    it(`builds ${t}`, () => {
      const c = buildChart(run, { type: t }, { validation })
      expect(c.type).toBe(t)
      const json = JSON.stringify(c.option)
      expect(json.length).toBeGreaterThan(50)
      expect(/NaN|Infinity|undefined/.test(json)).toBe(false)
      if (t === 'analog_bars') expect(c.table.rows).toHaveLength(run.quant.analogs.length)
      else expect(c.table.rows.length).toBeGreaterThan(0)
      expect(c.table.rows.every((r) => r.length === c.table.columns.length)).toBe(true)
      expect(c.table.rows.flat().some((v) => typeof v === 'number' && !Number.isFinite(v))).toBe(false)
      expect(c.caveat.length).toBeGreaterThan(20)
      // Options cross HTTP as JSON, which silently drops functions. None may be used, or the chart would differ on screen.
      const hasFn = (v: unknown): boolean => typeof v === 'function' || (!!v && typeof v === 'object' && Object.values(v as object).some(hasFn))
      expect(hasFn(c.option)).toBe(false)
      expect(JSON.parse(json)).toEqual(c.option)
    })
  }

  it('lists charts with availability based on the saved data', () => {
    const a = availableCharts(run)
    expect(a).toHaveLength(CHART_TYPES.filter(t => !isStudyChart(t)).length)
    expect(a.filter((x) => !x.ready).map(x => x.type)).toEqual(run.quant.analogs.length ? [] : ['analog_bars'])
  })

  it('rejects unknown types and unknown options', () => {
    expect(() => parseSpec({ type: 'pie_of_doom' })).toThrow(/Chart types/)
    expect(() => parseSpec({ type: 'fan', options: { data: [1, 2, 3] } })).toThrow()
  })

  it('says why a customer chart cannot be built before personas exist', () => {
    const bare = svc.create({ ...BRIEF, title: 'bare' })
    expect(() => buildChart(bare, { type: 'dot_grid' }, { validation })).toThrow(/no written customers/)
    expect(availableCharts(bare).find((x) => x.type === 'dot_grid')?.ready).toBe(false)
  })
})

