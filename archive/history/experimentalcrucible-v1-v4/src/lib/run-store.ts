import type { SavedRun } from '@/engine/types'

/**
 * Storage boundary. The app talks only to this interface so a Supabase-backed
 * implementation (runs table + RLS) can replace localStorage without UI changes.
 */
export interface RunStore {
  list(): Promise<SavedRun[]>
  get(id: string): Promise<SavedRun | undefined>
  save(run: SavedRun): Promise<void>
  remove(id: string): Promise<void>
  /** Change one run from its stored copy. Resolves to the new run, or undefined when it is gone. */
  update(id: string, fn: (r: SavedRun) => SavedRun): Promise<SavedRun | undefined>
}

const KEY = 'cruciblefish.runs.v1'
/** Runs kept in this browser. The oldest are dropped to make room. */
export const MAX_RUNS = 50

/** The browser refused to store the runs, usually because its storage is full. Nothing was changed. */
export class StorageFullError extends Error {
  constructor() {
    super('This browser’s storage is full, so nothing was saved. Free some browser storage for this site, then try again.')
  }
}

/** Keep the newest `max` runs. Returns what is kept and what was dropped. */
export function keepRuns(runs: SavedRun[], max = MAX_RUNS): { kept: SavedRun[]; dropped: SavedRun[] } {
  return { kept: runs.slice(0, max), dropped: runs.slice(max) }
}

/** What a saved run keeps: customer logs are large, so only the first 100, for the inspector. */
export const slimRun = (run: SavedRun): SavedRun => ({ ...run, result: { ...run.result, profiles: run.result.profiles.slice(0, 100) } })

export class LocalRunStore implements RunStore {
  private read(): SavedRun[] {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? (JSON.parse(raw) as SavedRun[]) : []
    } catch {
      return []
    }
  }
  /** Write all runs, or throw StorageFullError and leave what was stored before untouched. */
  private write(runs: SavedRun[]) {
    try {
      localStorage.setItem(KEY, JSON.stringify(keepRuns(runs).kept))
    } catch {
      throw new StorageFullError()
    }
  }
  async list() {
    return this.read()
  }
  async get(id: string) {
    return this.read().find((r) => r.id === id)
  }
  async save(run: SavedRun) {
    // Read storage again right before writing, so runs saved in another tab are kept.
    const rest = this.read().filter((r) => r.id !== run.id)
    this.write([slimRun(run), ...rest])
  }
  /** Change one saved run from what is stored now, not from a possibly stale copy in another tab. */
  async update(id: string, fn: (r: SavedRun) => SavedRun) {
    const all = this.read()
    const i = all.findIndex((r) => r.id === id)
    if (i < 0) return undefined
    const next = fn(all[i])
    all[i] = next
    this.write(all)
    return next
  }
  async remove(id: string) {
    this.write(this.read().filter((r) => r.id !== id))
  }
}
export const runStore: RunStore = new LocalRunStore()

/**
 * Ask the browser not to clear this site's storage when disk space runs low. Called after the
 * founder saves a run. Browsers may refuse or decide silently. Resolves to whether storage is persistent.
 */
export async function keepStorage(storage: Pick<StorageManager, 'persist' | 'persisted'> | undefined = globalThis.navigator?.storage): Promise<boolean> {
  if (!storage?.persist) return false
  try {
    return (await storage.persisted?.()) || (await storage.persist())
  } catch {
    return false
  }
}

export const newRunId = () =>
  `run_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Math.random().toString(36).slice(2, 8)}`

/** One ID per idea, kept through renames, so its runs stay together. */
export const newExperimentId = () => `exp_${Math.random().toString(36).slice(2, 10)}`

/* ------------------------------------------------------------ Open run */

const OPEN_RUN_KEY = 'cruciblefish.openRun.v1'

/** The saved run the workbench had open, so a refresh reopens it instead of a fresh sample run. */
export function openRunId(): string | undefined {
  try {
    return localStorage.getItem(OPEN_RUN_KEY) ?? undefined
  } catch {
    return undefined
  }
}
export function setOpenRunId(id: string | undefined) {
  try {
    if (id) localStorage.setItem(OPEN_RUN_KEY, id)
    else localStorage.removeItem(OPEN_RUN_KEY)
  } catch {
    // Storage blocked: a refresh just opens the sample again.
  }
}

/** The message for a failed save: the storage-full text, or a general one. */
export const saveErrorText = (e: unknown) => (e instanceof StorageFullError ? e.message : 'Could not save. Your entry is still in the form; try again.')