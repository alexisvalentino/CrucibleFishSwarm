import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_DEPTH, defaultSensitivity } from '@/engine/drivers'
import type { ReduceReport } from '@/engine/privacy'
import type { Brief, SegmentAdjust, DepthTier, EnsembleResult, MarketEvidence, RunConfig, RunMode, SavedRun } from '@/engine/types'
import { acceptBest, acceptFact, acceptedFacts, rejectFact, resetFact, type EvidenceInputs } from '@/engine/evidence'
import type { WorkerRequest, WorkerResponse } from '@/engine/worker'
import type { WhatIfChange, WhatIfResult } from '@/engine/whatif'
import { BASE_SEED, DEFAULT_MARKET, simMarket, withPricing, type MarketInputs } from '@/engine/market'
import { candidatePrices, priceSweep, type PriceRow } from '@/engine/pricing'
import { experimentIdFor } from '@/engine/experiment'
import { isLocalQuestion, runContext } from '@/engine/run-context'
import { askRunGuide } from '@/engine/run-guide'
import { api, type ApiStatus, type Audit, type GuideAnswer, type Judge } from '@/lib/api'
import { keepStorage, newExperimentId, newRunId, openRunId, runStore, setOpenRunId } from '@/lib/run-store'
import { makeResult, type ResultInput } from '@/engine/track-record'
import { ideaCheckFor } from '@/lib/idea-check'

/** What the workbench starts with and what New idea resets to: nothing filled in. */
export const EMPTY_BRIEF: Brief = { ideaName: '', targetUsers: '', coreOffer: '', currentWorkaround: '' }

/** The FixFinder demo. It loads only when the founder presses Try the example. */
export const SAMPLE_BRIEF: Brief = {
  ideaName: 'FixFinder',
  targetUsers: 'Homeowners who need regular cleaning, plus repairs or renovation work',
  coreOffer: 'Marketplace that matches homeowners with background-checked local service providers, with upfront quotes, booking and in-app payment',
  currentWorkaround: 'Asking neighbours, Facebook groups and calling contractors from Google search',
  region: 'Singapore',
  // Every answer is filled in, from how a Singapore home-services marketplace really works, not tuned
  // to a result: a 15% commission the provider pays on about S$90 jobs (a 3-hour clean), 2 jobs a month,
  // against the S$180 a month people spend today. Strangers in the home and in-app payment are the trust
  // risks. Competitors are strong (Helpling, Urban Company and others), margins on a 15% take are thin,
  // and electrical work needs a licence, so rules apply. The supply side is 40 providers needed, 12 signed up.
  // The result is whatever the rules give for these answers; see docs/test-results.md for the run.
  market: withPricing(
    {
      buyer: 'consumer',
      pricePerMonth: 0,
      frequency: 'weekly',
      trustRisk: true,
      trustKinds: ['home', 'money'],
      currency: 'SGD',
      currentSpend: 180,
      pain: 'medium',
      switching: 'some',
      channel: 'community',
      supply: { needed: 40, atStart: 12, readiness: 'some' },
      reference: { competition: 'strong', unitEconomics: 'thin', regulation: 'some', subsidy: false },
    },
    { model: 'commission', amount: 0, takeRate: 15, orderValue: 90, perMonth: 2, feePaidBy: 'provider' },
  ),
  // About S$12 to reach one person for the test, and a customer stays about 6 months.
  economics: { costPerPerson: 12, monthsKept: 6 },
}

/** Must match GUIDE_LIMITS.questionChars on the server. */
export const GUIDE_QUESTION_CHARS = 300
const GUIDE_THREAD_MAX = 40

export interface WorkbenchState {
  brief: Brief
  mode: RunMode
  depth: DepthTier
  seeds: number
  profiles: number
  sensitivity: Record<string, number>
  grounding?: ReduceReport
  result?: EnsembleResult
  running: boolean
  progress: number
  /** Counts finished runs the founder started with Run, so the page can open the plan after each. Slider and load runs don't count. */
  runsByUser: number
  error?: string
  savedRuns: SavedRun[]
  activeRunId?: string
  /** Quoted market facts from the web. They change inputs only when the founder accepts one. */
  evidence?: MarketEvidence
  /** `key` records the brief, depth and accepted facts the review was made for (see aiKey). */
  aiReview?: { segmentAdjust: SegmentAdjust; rationale: Record<string, string>; calls: number; key?: string }
  apiStatus?: ApiStatus & { offline?: boolean }
  busy?: Busy
  apiError?: string
  /** Run Guide chat for the current idea. Kept in memory only. */
  guideThread: GuideTurn[]
  /** AI Run Guide questions used for the current idea. */
  guideUsed: number
  /** Last price check, with the market inputs it was run for. */
  /** `profiles` and `seeds` are kept so the panel can say how coarse the numbers are. */
  priceCheck?: { rows: PriceRow[]; market: MarketInputs; profiles: number; seeds: number }
  /** Fields filled from the founder's website, so the form can say where they came from. */
  autofilled?: { url: string; fields: string[]; injectionWarning: boolean }
  /** The AI audit for one result. `forRun` ties it to that result, so a new run hides it. */
  audit?: Audit & { forRun: EnsembleResult }
  /** The AI idea check. key is the brief it was made for (judgeKey), so editing the idea hides it. */
  judge?: Judge & { key: string }
  /** The last what-if for the shown result. `forRun` ties it to that result, so a new run hides it. */
  whatIf?: WhatIfResult & { forRun: EnsembleResult }
  whatIfRunning?: boolean
  /**
   * The last full Run, kept while quick previews replace the shown result. The chart draws it as a faint
   * reference line, so each change shows what it moved. A new full Run becomes the reference itself.
   */
  anchor?: EnsembleResult
  /** A scenario the founder pinned to compare against ("A"): its middle line, day-30 share and action. */
  pinned?: { series: Array<{ day: number; p50: number }>; p50: number; action: string }
  /** An input changed and a preview is about to run, so the "old numbers" banner stays out of the way. */
  previewPending?: boolean
  /** Customer the Customers tab should open, e.g. after clicking a flipped customer. */
  focusProfile?: string
}

export interface GuideTurn {
  q: string
  a: string
  /** 'ai' = model answer, 'local' = exact lookup from run data, 'error' = not answered. */
  source: 'ai' | 'local' | 'error'
  /** AI answers: the run data cited, checked on the server. */
  refs?: GuideAnswer['refs']
  /** AI answers: numbers not found in this run's data. */
  unmatched?: string[]
  /** Results changed after this answer, so it may describe an earlier run. */
  stale?: boolean
}

type Busy = 'ai' | 'evidence' | 'guide' | 'autofill' | 'audit' | 'judge'

/** The brief text and market answers an AI idea check was made for. */
export const judgeKey = (b: Brief) => {
  // The founder's own idea-check answers override the AI's anyway, so changing them keeps the check.
  const { reference: _r, ...market } = b.market ?? ({} as NonNullable<Brief['market']>)
  return JSON.stringify([b.ideaName, b.targetUsers, b.coreOffer, b.currentWorkaround, b.region ?? '', market])
}

/** The simulation config for the current workbench state. */
function configFrom(cur: WorkbenchState): RunConfig {
  return {
    // AI mode without fetched adjustments falls back to rules until the AI review runs.
    segmentAdjust: cur.mode === 'ai' ? cur.aiReview?.segmentAdjust : undefined,
    mode: cur.mode,
    depth: cur.depth,
    seeds: cur.seeds,
    profiles: cur.profiles,
    days: 30,
    // Fixed seed: wording and the idea name never change results, only the inputs that model the market.
    baseSeed: BASE_SEED,
    sensitivity: cur.sensitivity,
    priors: cur.mode === 'customer_data' ? cur.grounding?.priors : undefined,
    market: simMarket(cur.brief.market ?? DEFAULT_MARKET),
  }
}

/** What the AI review depends on. A review made for another key is out of date. */
function aiKey(cur: WorkbenchState): string {
  const b = cur.brief
  const facts = acceptedFacts(cur.evidence).map((f) => f.id)
  return JSON.stringify([b.targetUsers, b.coreOffer, b.currentWorkaround, b.region ?? '', cur.depth, facts])
}

/** Whether pressing Run in the current mode needs a new AI review first. */
const needsAiReview = (cur: WorkbenchState) => cur.mode === 'ai' && (!cur.aiReview || cur.aiReview.key !== aiKey(cur))

/** AI-Assisted runs use at most this many profiles. */
export const AI_MAX_PROFILES = 100

export function useWorkbench() {
  const [s, setS] = useState<WorkbenchState>({
    brief: EMPTY_BRIEF,
    // Rules only by default: the same inputs always give the same result, and no model calls are spent.
    mode: 'rule',
    depth: DEFAULT_DEPTH,
    seeds: 5,
    profiles: 100,
    sensitivity: defaultSensitivity(),
    running: false,
    progress: 0,
    runsByUser: 0,
    savedRuns: [],
    guideThread: [],
    guideUsed: 0,
  })
  const workerRef = useRef<Worker | null>(null)
  /** True once the founder picks a mode, so the AI fallback never overrides their choice. */
  const modeChosen = useRef(false)
  /** Set by a Run press; the run it starts (after any AI review) records its id in userRunId. */
  const userRunPending = useRef(false)
  const userRunId = useRef<number | undefined>(undefined)
  const reqId = useRef(0)
  /** Side jobs (what-ifs) count down from -1; each keeps its latest id so a reply to an older request is dropped. */
  const sideId = useRef(0)
  const whatIfId = useRef(0)
  const stateRef = useRef(s)
  stateRef.current = s

  useEffect(() => {
    const w = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = w
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data
      // What-ifs use negative ids, so they never collide with a run's progress or result.
      if (m.id < 0) {
        if (m.id !== whatIfId.current) return
        if (m.type === 'whatif') setS((p) => (p.result ? { ...p, whatIfRunning: false, whatIf: { ...m.result, forRun: p.result } } : { ...p, whatIfRunning: false }))
        else if (m.type === 'error') setS((p) => ({ ...p, whatIfRunning: false, apiError: m.message }))
        return
      }
      if (m.id !== reqId.current) return // stale response from a superseded run
      if (m.type === 'progress') setS((p) => ({ ...p, progress: m.done / m.total }))
      else if (m.type === 'done')
        setS((p) => ({
          ...p,
          result: m.result,
          // A full run is the new reference; a preview keeps the one before it (or the run it replaced).
          anchor: m.result.quick ? (p.anchor ?? (p.result && !p.result.quick ? p.result : undefined)) : m.result,
          previewPending: false,
          running: false,
          progress: 1,
          runsByUser: m.id === userRunId.current ? p.runsByUser + 1 : p.runsByUser,
          error: undefined,
          // A new result is a new, unsaved run. Detach it from the saved run so saving never
          // overwrites a run saved earlier.
          activeRunId: undefined,
          // Earlier answers described the previous result; mark them so nobody misreads them.
          guideThread: p.guideThread.map((t) => ({ ...t, stale: true })),
        }))
      else if (m.type === 'error') setS((p) => ({ ...p, running: false, previewPending: false, error: m.message }))
    }
    // A crash inside the worker (not a thrown run error) would otherwise leave Run stuck on "Running".
    w.onerror = (e) => {
      e.preventDefault()
      setS((p) => ({ ...p, running: false, previewPending: false, error: 'The simulation stopped unexpectedly. Your inputs are kept; press Run to try again.' }))
    }
    void runStore.list().then((savedRuns) => setS((p) => ({ ...p, savedRuns })))
    // Another tab saved a run: show it here too, so this tab never writes over it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith('cruciblefish.runs')) void runStore.list().then((savedRuns) => setS((p) => ({ ...p, savedRuns })))
    }
    window.addEventListener('storage', onStorage)
    return () => {
      w.terminate()
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  /**
   * `over` is saved to state; `configOnly` changes only this run's config, e.g. the free opening baseline.
   * `quick` is for slider moves and live previews: see runEnsemble. A preview does not mark the app as
   * running, so the Run button and the chart don't flicker on every change.
   */
  const run = useCallback((over: Partial<WorkbenchState> = {}, configOnly: Partial<WorkbenchState> = {}, quick = false) => {
    const cur = { ...stateRef.current, ...over }
    if (!workerRef.current) return
    const config = configFrom({ ...cur, ...configOnly })
    const id = ++reqId.current
    // The next run started after a Run press is the founder's; any later run (a slider) is not.
    userRunId.current = userRunPending.current ? id : undefined
    userRunPending.current = false
    setS((p) => ({ ...p, ...over, ...(quick ? { error: undefined } : { running: true, progress: 0, error: undefined }) }))
    workerRef.current.postMessage({ id, config, quick } satisfies WorkerRequest)
  }, [])

  /**
   * Live preview: after the founder changes an input that moves the simulation, re-run it as a quick
   * run once they pause. It uses no AI and skips the slow checks, so the result is marked a preview and
   * cannot be saved until Run does the full pass. Only founder edits call this, never loading a saved run.
   */
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedulePreview = useCallback(() => {
    if (!stateRef.current.result) return
    clearTimeout(previewTimer.current)
    setS((p) => (p.previewPending ? p : { ...p, previewPending: true }))
    previewTimer.current = setTimeout(() => {
      const cur = stateRef.current
      const idle = cur.result && !cur.running && !cur.busy && !(cur.mode === 'customer_data' && !cur.grounding)
      const was = cur.result?.config
      const key = (c: Partial<RunConfig>) => JSON.stringify([c.depth, c.seeds, c.profiles, c.market, c.sensitivity])
      const differs = !!was && (key(configFrom(cur)) !== key(was) || !!configFrom(cur).priors !== !!(was as { hasPriors?: boolean }).hasPriors)
      if (idle && differs) run({}, {}, true)
      else setS((p) => ({ ...p, previewPending: false }))
    }, 150)
  }, [run])

  const set = useCallback(
    <K extends keyof WorkbenchState>(k: K, v: WorkbenchState[K]) => {
      if (k === 'mode') modeChosen.current = true
      // Only an edit that changes the market answers (not the idea's words) can move the simulation.
      const moves =
        k === 'depth' || k === 'seeds' || k === 'profiles' || (k === 'brief' && JSON.stringify((v as Brief).market) !== JSON.stringify(stateRef.current.brief.market))
      setS((p) => ({ ...p, [k]: v }))
      if (moves) schedulePreview()
    },
    [schedulePreview],
  )

  /**
   * Price check: re-runs the current setup at several monthly prices and compares
   * paying customers and simulated revenue. Base runs only (no driver attribution), so it takes well under a second.
   */
  const checkPrices = useCallback(() => {
    const cur = stateRef.current
    const m = simMarket(cur.brief.market ?? DEFAULT_MARKET)
    const config = configFrom(cur)
    const rows = priceSweep(config, candidatePrices(m))
    setS((p) => ({ ...p, priceCheck: { rows, market: m, profiles: config.profiles, seeds: config.seeds } }))
    return rows
  }, [])


  /** Slider changes recompute locally as quick runs (no API calls, no slow checks); Run does the full pass. */
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const setSensitivity = useCallback(
    (id: string, v: number) => {
      const sensitivity = { ...stateRef.current.sensitivity, [id]: v }
      setS((p) => ({ ...p, sensitivity }))
      clearTimeout(debounce.current)
      debounce.current = setTimeout(() => run({ sensitivity }, {}, true), 120)
    },
    [run],
  )
  /** Put every driver back to its default and run once. Cancels a slider run that is still waiting. */
  const resetSensitivity = useCallback(() => {
    clearTimeout(debounce.current)
    run({ sensitivity: defaultSensitivity() }, {}, true)
  }, [run])

  /** Pin the shown result as scenario A, so later changes draw against it. Unpin with no argument. */
  const pin = useCallback((on = true) => {
    setS((p) => {
      if (!on || !p.result) return { ...p, pinned: undefined }
      return { ...p, pinned: { series: p.result.series.map((d) => ({ day: d.day, p50: d.p50 })), p50: p.result.final.p50, action: p.result.verdict.action } }
    })
  }, [])

  /**
   * Log the real 14-day count against a saved run. The prediction stored with it is the one the saved
   * run froze. Nothing in the simulation changes from it; see engine/track-record.
   */
  const logResult = useCallback(async (runId: string, input: ResultInput) => {
    const run = await runStore.get(runId)
    if (!run) throw new Error('That saved run is gone. Save the run again first.')
    const testResult = makeResult(run, input)
    await runStore.update(runId, (r) => ({ ...r, testResult }))
    const savedRuns = await runStore.list()
    setS((p) => ({ ...p, savedRuns }))
    return testResult
  }, [])
  const clearResult = useCallback(async (runId: string) => {
    await runStore.update(runId, ({ testResult: _t, ...r }) => r)
    const savedRuns = await runStore.list()
    setS((p) => ({ ...p, savedRuns }))
  }, [])

  /** Save the current result to Saved runs, so it can be reopened, compared and survives a refresh. */
  const save = useCallback(async () => {
    const cur = stateRef.current
    // A slider preview lacks the checks a saved run carries; Run makes a full one first.
    if (!cur.result || cur.result.quick) return
    const prev = cur.activeRunId ? await runStore.get(cur.activeRunId) : undefined
    // A saved run keeps the brief it was saved with, including its experiment ID.
    const brief = prev?.brief ?? { ...cur.brief, experimentId: experimentIdFor(cur.brief, cur.savedRuns, newExperimentId) }
    const rec: SavedRun = {
      id: cur.activeRunId ?? newRunId(),
      createdAt: prev?.createdAt ?? new Date().toISOString(),
      brief,
      result: cur.result,
      evidence: cur.evidence,
      // Saving again must never drop a real test count the founder already logged.
      ...(prev?.testResult ? { testResult: prev.testResult } : {}),
    }
    await runStore.save(rec)
    void keepStorage()
    const savedRuns = await runStore.list()
    // Later runs of this idea, renamed or not, stay in the same experiment.
    setS((p) => ({ ...p, savedRuns, activeRunId: rec.id, brief: { ...p.brief, experimentId: brief.experimentId } }))
    return rec
  }, [])

  const load = useCallback((r: SavedRun) => {
    const c = r.result.config
    setS((p) => ({
      ...p,
      brief: r.brief,
      mode: c.mode,
      depth: c.depth,
      seeds: c.seeds,
      profiles: c.profiles,
      sensitivity: c.sensitivity,
      result: r.result,
      anchor: r.result,
      pinned: undefined,
      previewPending: false,
      evidence: r.evidence,
      activeRunId: r.id,
      guideThread: [],
      guideUsed: 0,
    }))
  }, [])

  // The workbench opens empty. The one thing done on load: if a saved run was open before a refresh,
  // it reopens with its result. The demo runs only from Try the example.
  const reopened = useRef(false)
  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      const id = openRunId()
      const rec = id ? await runStore.get(id) : undefined
      if (cancelled) return
      if (rec) {
        reopened.current = true
        load(rec)
      }
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [load])

  // Remember which saved run is open, so a refresh comes back to it.
  useEffect(() => {
    // Skip the first render: activeRunId starts empty and would clear the id before it is read.
    if (!reopened.current && !s.activeRunId && !s.result) return
    setOpenRunId(s.activeRunId)
  }, [s.activeRunId, s.result])

  const newIdea = useCallback(() => {
    reqId.current++
    setS((p) => ({
      ...p,
      brief: EMPTY_BRIEF,
      // A run saved when depth was a setting may have 5 or 15 drivers; a new idea goes back to the default.
      depth: DEFAULT_DEPTH,
      sensitivity: defaultSensitivity(),
      grounding: undefined,
      evidence: undefined,
      // Keep the founder's mode; Customer Data needs a new file for a new idea, so it starts as Baseline.
      mode: p.mode === 'customer_data' ? 'rule' : p.mode,
      result: undefined,
      anchor: undefined,
      pinned: undefined,
      previewPending: false,
      activeRunId: undefined,
      running: false,
      aiReview: undefined,
      autofilled: undefined,
      guideThread: [],
      guideUsed: 0,
    }))
  }, [])
  /** Empty-state shortcut: fill in the sample brief and run it with the free rules-only baseline. The selected mode is kept. */
  const loadExample = useCallback(() => {
    const over: Partial<WorkbenchState> = {
      brief: SAMPLE_BRIEF,
      depth: DEFAULT_DEPTH,
      sensitivity: defaultSensitivity(),
      grounding: undefined,
      evidence: undefined,
      activeRunId: undefined,
      aiReview: undefined,
      autofilled: undefined,
      pinned: undefined,
      guideThread: [],
      guideUsed: 0,
    }
    const mode = stateRef.current.mode === 'ai' ? 'rule' : stateRef.current.mode
    run(over, { mode: mode === 'customer_data' ? 'rule' : mode })
  }, [run])
  /* ------------------------------------------------------------- server calls */

  const withBusy = async <T,>(key: Busy, fn: () => Promise<T>) => {
    setS((p) => ({ ...p, busy: key, apiError: undefined }))
    try {
      return await fn()
    } catch (e) {
      setS((p) => ({ ...p, apiError: e instanceof Error ? e.message : String(e) }))
    } finally {
      setS((p) => ({ ...p, busy: undefined }))
    }
  }

  /**
   * `auto` is the review started on page load. If the founder picks another mode while it is
   * in flight, the review is kept for later but does not switch the mode back.
   */
  const fetchAiReview = useCallback(
    (maxCalls = 4, auto = false, byUser = false) =>
      withBusy('ai', async () => {
        const cur = stateRef.current
        const facts = acceptedFacts(cur.evidence).map((f) => ({ claim: f.claim, quote: f.quote }))
        const out = await api.aiAssist(cur.brief, cur.depth, maxCalls, facts)
        const aiReview = { segmentAdjust: out.segmentAdjust, rationale: out.rationale, calls: out.calls, key: aiKey(cur) }
        if (auto && stateRef.current.mode !== 'ai') return setS((p) => ({ ...p, aiReview }))
        // AI-Assisted runs are capped at 100 profiles; the panel says so next to the field.
        if (byUser) userRunPending.current = true
        run({ mode: 'ai', aiReview, profiles: Math.min(stateRef.current.profiles, AI_MAX_PROFILES) })
      }),
    [run],
  )

  /**
   * Baseline is the default mode. If AI-Assisted is picked and the server has no AI key or can't be
   * reached, the mode falls back to Baseline so Run still works; it never overrides a mode the founder picked.
   */
  const refreshStatus = useCallback(async () => {
    const fallback = (apiStatus: WorkbenchState['apiStatus']) =>
      setS((p) => ({ ...p, apiStatus, mode: !apiStatus?.ai && p.mode === 'ai' && !modeChosen.current ? 'rule' : p.mode }))
    try {
      const apiStatus = await api.status()
      fallback(apiStatus)
      return apiStatus
    } catch {
      fallback({ ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 0, offline: true })
    }
  }, [])
  useEffect(() => {
    // Opening the page runs nothing and spends no model calls. An AI review is fetched only when the founder presses Run.
    void refreshStatus()
  }, [refreshStatus])

  /**
   * The one Run button: fetches an AI review only when the mode needs one and the current review
   * is missing or was made for different inputs, then runs once.
   */
  const runAll = useCallback(() => {
    const cur = stateRef.current
    if (cur.running || cur.busy) return
    if (needsAiReview(cur)) return void fetchAiReview(4, false, true)
    userRunPending.current = true
    run({ activeRunId: undefined })
  }, [run, fetchAiReview])

  /** Recovery when the AI review fails: switch to the free baseline and run it once. */
  const runBaseline = useCallback(() => {
    if (stateRef.current.running || stateRef.current.busy) return
    modeChosen.current = true
    userRunPending.current = true
    run({ mode: 'rule', activeRunId: undefined, apiError: undefined })
  }, [run])

  const fetchEvidence = useCallback(
    (readPages: boolean) =>
      withBusy('evidence', async () => {
        const evidence = await api.evidence(stateRef.current.brief, readPages)
        // New facts start as pending, so the current result stays valid until one is accepted.
        setS((p) => ({ ...p, evidence }))
      }),
    [],
  )
  /** Fill empty brief fields from the founder's own page. Fields already typed are never replaced. */
  const autofill = useCallback(
    (url: string) =>
      withBusy('autofill', async () => {
        const out = await api.autofill(url)
        const cur = stateRef.current
        const b = { ...cur.brief, websiteUrl: out.url }
        const filled: string[] = []
        for (const [k, v] of Object.entries(out.fields) as Array<[keyof typeof out.fields, string | undefined]>) {
          if (v && !String(b[k] ?? '').trim()) {
            b[k] = v
            filled.push(k)
          }
        }
        const m = { ...(b.market ?? DEFAULT_MARKET) }
        if (out.market.buyer && !cur.brief.market) {
          m.buyer = out.market.buyer
          filled.push('buyer')
        }
        // Only fill a price the founder hasn't set. The site's price is read as a USD monthly subscription.
        const untouched = !cur.brief.market || (!cur.brief.market.pricing && cur.brief.market.pricePerMonth === DEFAULT_MARKET.pricePerMonth)
        if (out.market.pricePerMonth && out.market.pricePerMonth > 0 && untouched) {
          Object.assign(m, withPricing({ ...m, currency: 'USD' }, { model: 'subscription', amount: out.market.pricePerMonth, period: 'month' }))
          filled.push('pricePerMonth')
        }
        b.market = m
        setS((p) => ({ ...p, brief: b, autofilled: { url: out.url, fields: filled, injectionWarning: out.injectionWarning } }))
      }),
    [],
  )

  /**
   * Accept, reject or reset one fact. This only changes the inputs; nothing runs until the
   * founder presses Run, so several facts can be used and then run once.
   */
  const decideFact = useCallback((id: string, action: 'accept' | 'reject' | 'reset') => {
    const cur = stateRef.current
    if (!cur.evidence) return
    const inp: EvidenceInputs = { market: cur.brief.market ?? DEFAULT_MARKET, sensitivity: cur.sensitivity }
    const fn = action === 'accept' ? acceptFact : action === 'reject' ? rejectFact : resetFact
    const out = fn(cur.evidence, id, inp)
    setS((p) => ({ ...p, evidence: out.evidence, brief: { ...p.brief, market: out.inputs.market }, sensitivity: out.inputs.sensitivity }))
  }, [])

  /**
   * Use the best fact for every input that has none in use yet (a price takes the middle one). Facts that
   * disagree are left for the founder. Returns how many were used and how many inputs were left to choose.
   */
  const applyBestFacts = useCallback((): { used: number; conflicts: number } => {
    const cur = stateRef.current
    if (!cur.evidence) return { used: 0, conflicts: 0 }
    const inp: EvidenceInputs = { market: cur.brief.market ?? DEFAULT_MARKET, sensitivity: cur.sensitivity }
    const out = acceptBest(cur.evidence, inp)
    if (out.used.length) setS((p) => ({ ...p, evidence: out.evidence, brief: { ...p.brief, market: out.inputs.market }, sensitivity: out.inputs.sensitivity }))
    return { used: out.used.length, conflicts: out.conflicts }
  }, [])

  /**
   * Run Guide: profile questions and everything when AI is unavailable are answered locally
   * from run data. Other questions make one capped model call with a compact run summary.
   */
  const askGuide = useCallback(async (question: string) => {
    const cur = stateRef.current
    const r = cur.result
    const q = question.trim().slice(0, GUIDE_QUESTION_CHARS)
    if (!r || !q || cur.busy === 'guide') return
    const add = (t: GuideTurn) => setS((p) => ({ ...p, guideThread: [...p.guideThread, t].slice(-GUIDE_THREAD_MAX) }))
    const cap = cur.apiStatus?.guideCap ?? 20
    if (isLocalQuestion(q) || !cur.apiStatus?.ai || cur.guideUsed >= cap) {
      const prefix = !isLocalQuestion(q) && cur.apiStatus?.ai && cur.guideUsed >= cap ? `AI question limit reached (${cap} for this idea), so this is the basic answer. ` : ''
      add({ q, a: prefix + askRunGuide(q, r), source: 'local' })
      return
    }
    setS((p) => ({ ...p, busy: 'guide', apiError: undefined }))
    try {
      const history = cur.guideThread.filter((t) => t.source === 'ai' && !t.stale).map(({ q, a }) => ({ q, a }))
      const out = await api.guide(q, history, cur.guideUsed, runContext(cur.brief, r, cur.evidence, undefined, ideaCheckFor(cur.brief, cur.judge).shown))
      setS((p) => ({ ...p, guideUsed: out.used, guideThread: [...p.guideThread, { q, a: out.answer, source: 'ai' as const, refs: out.refs, unmatched: out.unmatched }].slice(-GUIDE_THREAD_MAX) }))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // Count a refused question as used up, so the counter matches what the server enforces.
      if (/used all/.test(msg)) setS((p) => ({ ...p, guideUsed: cap }))
      add({ q, a: `Not answered: ${msg}`, source: 'error' })
    } finally {
      setS((p) => ({ ...p, busy: undefined }))
    }
  }, [])

  /**
   * Seed-paired what-if: the shown run's seeds with one change switched on after `fromDay`. Runs in
   * the worker and never replaces the result; a full run with the change is a separate step.
   */
  const runWhatIf = useCallback((change: WhatIfChange, fromDay: number) => {
    const cur = stateRef.current
    if (!cur.result || !workerRef.current || cur.running) return
    const id = (whatIfId.current = --sideId.current)
    setS((p) => ({ ...p, whatIfRunning: true, apiError: undefined }))
    workerRef.current.postMessage({ id, config: configFrom(cur), whatIf: { change, fromDay, profiles: cur.result.profiles } } satisfies WorkerRequest)
  }, [])
  const clearWhatIf = useCallback(() => setS((p) => ({ ...p, whatIf: undefined })), [])
  /** Run the what-if's inputs in full, as a new unsaved run the founder can save and compare. */
  const runWithWhatIf = useCallback(() => {
    const cur = stateRef.current
    const w = cur.whatIf
    if (!w || cur.running || cur.busy) return
    run({ brief: { ...cur.brief, market: w.market }, activeRunId: undefined, whatIf: undefined })
  }, [run])
  const focusProfile = useCallback((id: string | undefined) => setS((p) => ({ ...p, focusProfile: id })), [])

  /** One AI call that writes up this run: summary, blind spots, checks, next actions. Advice only; the simulation is unchanged. */
  const fetchAudit = useCallback(async () => {
    const cur = stateRef.current
    const r = cur.result
    // A live preview skips the stability and input-swing checks the write-up builds on; a full Run has them.
    if (!r || r.quick || cur.busy || !cur.apiStatus?.ai) return
    setS((p) => ({ ...p, busy: 'audit', apiError: undefined }))
    try {
      const out = await api.audit(runContext(cur.brief, r, cur.evidence, cur.aiReview?.rationale, ideaCheckFor(cur.brief, cur.judge).shown))
      setS((p) => ({ ...p, audit: { ...out, forRun: r } }))
    } catch (e) {
      setS((p) => ({ ...p, apiError: e instanceof Error ? e.message : String(e) }))
    } finally {
      setS((p) => ({ ...p, busy: undefined }))
    }
  }, [])
  /** One AI call that codes the idea's missing answers and gives its own read. Never changes the simulation. */
  const fetchJudge = useCallback(async () => {
    const cur = stateRef.current
    if (cur.busy || !cur.apiStatus?.ai) return
    const key = judgeKey(cur.brief)
    setS((p) => ({ ...p, busy: 'judge', apiError: undefined }))
    try {
      const facts = acceptedFacts(cur.evidence).map((f) => ({ claim: f.claim, quote: f.quote }))
      const out = await api.judge(cur.brief, facts)
      setS((p) => ({ ...p, judge: { ...out, key } }))
    } catch (e) {
      setS((p) => ({ ...p, apiError: e instanceof Error ? e.message : String(e) }))
    } finally {
      setS((p) => ({ ...p, busy: undefined }))
    }
  }, [])
  // True when the inputs no longer match the shown result, so the panel can say "run to update".
  const inputsChanged = useMemo(() => {
    if (!s.result || s.running) return false
    const next = configFrom(s)
    const was = s.result.config
    const key = (c: Partial<RunConfig> & { hasPriors?: boolean }, priors: boolean) =>
      JSON.stringify([c.mode === 'ai' ? 'ai' : c.mode, c.depth, c.seeds, c.profiles, c.market, c.sensitivity, priors])
    // In AI mode, a review made for an older brief also makes the result out of date.
    return key(next, !!next.priors) !== key(was, !!was.hasPriors) || (s.mode === 'ai' && !!s.aiReview && s.aiReview.key !== aiKey(s))
  }, [s])
  // Same check without the run mode: a what-if reruns the shown result's own config, so a Baseline
  // result shown while AI-Assisted is selected (the page opens that way) is still a valid start.
  const marketChanged = useMemo(() => {
    if (!s.result || s.running) return false
    const next = configFrom(s)
    const was = s.result.config
    const key = (c: Partial<RunConfig>) => JSON.stringify([c.depth, c.seeds, c.profiles, c.market, c.sensitivity])
    return key(next) !== key(was) || !!next.priors !== !!was.hasPriors
  }, [s])
  const aiReviewNeeded = needsAiReview(s)
  // The untouched sample: labelled as an example, and clearing it needs no confirmation.
  const isSample = JSON.stringify(s.brief) === JSON.stringify(SAMPLE_BRIEF) && !s.activeRunId

  return {
    s, inputsChanged, marketChanged, aiReviewNeeded, isSample, runAll, runBaseline, set, run, setSensitivity, resetSensitivity, save, load, newIdea, loadExample,
    pin, logResult, clearResult, schedulePreview,
    fetchAiReview, fetchEvidence, autofill, decideFact, applyBestFacts, refreshStatus, askGuide, fetchAudit, fetchJudge, checkPrices,
    runWhatIf, clearWhatIf, runWithWhatIf, focusProfile,
  }
}

export type Workbench = ReturnType<typeof useWorkbench>

