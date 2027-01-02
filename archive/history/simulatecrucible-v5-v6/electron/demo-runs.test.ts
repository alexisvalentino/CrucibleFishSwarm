import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { RunService } from '../src/core/service'
import { repeatStudy, studyReport } from '../src/core/adaptive-study'
import { initializeDemos } from './demo-runs'

it('opens the bundled RIKONA and 100XVC demos on first launch and respects new runs and deletions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-demo-'))
  try {
    const runs = path.join(dir, 'runs')
    initializeDemos(dir)
    const svc = new RunService(runs, path.resolve('data/reference/cases.json'))
    const list = svc.list()
    expect(list).toHaveLength(2)
    const [expedition, rikona] = list.map(s => svc.get(s.id)!)
    expect(expedition.id).toBe('demo-100x-os')
    expect(expedition.title).toBe('100XVC - Expedition 2027 (100X OS) (Demo)')
    expect(rikona.id).toBe('demo-rikona')
    expect(rikona.title).toBe('RIKONA (Demo)')
    for (const run of [expedition, rikona]) {
      expect(run.reviewDepth).toBe('deep')
      expect(run.parent).toBeUndefined()
      expect(run.chat).toEqual([])
      expect(run.operationalContext).toBeUndefined()
      expect(run.personas).toHaveLength(100)
      expect(run.threads).toHaveLength(6)
      expect(run.audit?.findings).toHaveLength(7)
      expect(run.founderPlan?.sections).toHaveLength(12)
      expect(run.specialRequestResolution?.status).toBe('fulfilled')
      const completion = svc.runCompletion(run.id)
      expect(completion.ready).toBe(true)
      expect(completion.writtenCustomers).toEqual({ count: 100, complete: true })
    }
    expect(rikona.adaptiveStudy!.profiles).toHaveLength(400)
    expect(rikona.adaptiveStudy!.journeys).toHaveLength(400)
    expect(studyReport(rikona.adaptiveStudy!).results?.metrics.find(m => m.id === 'consentedShare')).toMatchObject({ count: 74, denominator: 151 })
    expect(studyReport(rikona.adaptiveStudy!).results?.metrics.find(m => m.id === 'completedCleanShare')).toMatchObject({ count: 54, denominator: 400 })
    expect(repeatStudy(rikona.adaptiveStudy!).repeatability).toEqual(rikona.adaptiveStudy!.repeatability)

    expect(expedition.adaptiveStudy!.profiles).toHaveLength(25000)
    expect(expedition.adaptiveStudy!.journeys).toHaveLength(25000)
    expect(studyReport(expedition.adaptiveStudy!).results?.metrics.find(m => m.id === 'onboardedShare')).toMatchObject({ count: 6383, denominator: 25000 })
    expect(studyReport(expedition.adaptiveStudy!).results?.metrics.find(m => m.id === 'completed100dRate')).toMatchObject({ count: 1920, denominator: 6383 })
    expect(expedition.adaptiveStudy!.repeatability?.matchesPrimary).toBe(true)

    expect(fs.existsSync(path.join(dir, 'conversation.json'))).toBe(false)
    const personal = svc.create({ title: 'My idea', mode: 'new_startup', brief: { ideaName: 'My idea', targetUsers: 'Owners', coreOffer: 'A different service' }, answers: {}, settings: { seeds: 2, profiles: 10, days: 7 } })
    expect(svc.list()).toHaveLength(3)
    svc.delete(rikona.id)
    initializeDemos(dir)
    expect(svc.get(rikona.id)).toBeNull()
    expect(svc.get(expedition.id)?.title).toBe('100XVC - Expedition 2027 (100X OS) (Demo)')
    expect(svc.get(personal.id)?.title).toBe('My idea')
    svc.delete(expedition.id); svc.delete(personal.id)
    initializeDemos(dir)
    expect(svc.list()).toEqual([])
  } finally { fs.rmSync(dir, { recursive: true }) }
})

it('leaves existing workspaces alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-existing-'))
  try {
    const runs = path.join(dir, 'runs')
    fs.mkdirSync(runs)
    fs.writeFileSync(path.join(runs, 'mine.json'), '{}')
    initializeDemos(dir)
    expect(fs.readdirSync(runs)).toEqual(['mine.json'])
  } finally { fs.rmSync(dir, { recursive: true }) }
})