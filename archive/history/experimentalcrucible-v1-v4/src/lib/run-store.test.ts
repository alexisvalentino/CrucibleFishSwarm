import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedRun } from '@/engine/types'
import { LocalRunStore, MAX_RUNS, StorageFullError, keepRuns, keepStorage } from './run-store'

describe('keepStorage', () => {
  it('asks the browser to keep storage when it is not kept yet', async () => {
    const persist = vi.fn(async () => true)
    expect(await keepStorage({ persisted: async () => false, persist })).toBe(true)
    expect(persist).toHaveBeenCalledOnce()
  })
  it('does not ask again when storage is already kept', async () => {
    const persist = vi.fn(async () => true)
    expect(await keepStorage({ persisted: async () => true, persist })).toBe(true)
    expect(persist).not.toHaveBeenCalled()
  })
  it('reports a refusal, a missing API or an error as not kept', async () => {
    expect(await keepStorage({ persisted: async () => false, persist: async () => false })).toBe(false)
    expect(await keepStorage(undefined)).toBe(false)
    expect(await keepStorage({ persisted: async () => false, persist: async () => Promise.reject(new Error('blocked')) })).toBe(false)
  })
})

/** A minimal localStorage: a map, with an optional size limit like a real browser's. */
function fakeStorage(limit = Infinity) {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new DOMException('full', 'QuotaExceededError')
      m.set(k, v)
    },
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  }
}

const result = { profiles: [], events: [], series: [], config: {} } as unknown as SavedRun['result']
const run = (i: number): SavedRun => ({
  id: `run_${i}`,
  createdAt: `2026-12-${String((i % 28) + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00Z`,
  brief: { ideaName: `Idea ${i}`, targetUsers: 'u', coreOffer: 'o', currentWorkaround: 'w' },
  result,
})

describe('keeping runs', () => {
  it('keeps the newest runs and drops the oldest past the limit', () => {
    // Newest first.
    const runs = Array.from({ length: 60 }, (_, i) => run(i))
    const { kept, dropped } = keepRuns(runs)
    expect(kept).toHaveLength(MAX_RUNS)
    expect(dropped.map((r) => r.id)).toEqual(runs.slice(MAX_RUNS).map((r) => r.id))
    expect(keepRuns(runs.slice(0, 3)).dropped).toEqual([])
  })
})

describe('LocalRunStore', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage())
  })

  it('updates from the stored copy, so a change made in another tab is kept', async () => {
    const store = new LocalRunStore()
    await store.save(run(1))
    // Another tab renames the run.
    await new LocalRunStore().update('run_1', (r) => ({ ...r, brief: { ...r.brief, ideaName: 'Renamed' } }))
    // This tab then changes something else, from the store and not from its stale copy.
    await store.update('run_1', (r) => ({ ...r, brief: { ...r.brief, region: 'SG' } }))
    const [saved] = await store.list()
    expect(saved.brief).toMatchObject({ ideaName: 'Renamed', region: 'SG' })
    expect(await store.update('run_missing', (r) => r)).toBeUndefined()
  })

  it('loads runs saved by older versions with logged results, and keeps them', async () => {
    const old = { ...run(1), outcomes: [{ converted: 6, exposed: 40, grade: 'GO' }], passRule: { goAt: 5, stopBelow: 2, people: 40, days: 14, source: 'model' } }
    localStorage.setItem('cruciblefish.runs.v1', JSON.stringify([old]))
    const store = new LocalRunStore()
    expect((await store.list()).map((r) => r.id)).toEqual(['run_1'])
    await store.save(run(2))
    expect((await store.list()).map((r) => r.id)).toEqual(['run_2', 'run_1'])
  })

  it('throws StorageFullError and keeps what was stored when the browser is full', async () => {
    vi.stubGlobal('localStorage', fakeStorage(1200))
    const store = new LocalRunStore()
    await store.save(run(1))
    const big = { ...run(2), brief: { ...run(2).brief, coreOffer: 'x'.repeat(2000) } }
    await expect(store.save(big)).rejects.toBeInstanceOf(StorageFullError)
    expect((await store.list()).map((r) => r.id)).toEqual(['run_1'])
  })
})