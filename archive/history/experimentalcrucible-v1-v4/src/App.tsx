import { actionName } from '@/engine/actions'
import { plan } from '@/engine/advice'
import { Suspense, useEffect, useRef, useState } from 'react'
import { lazy } from 'react'
import { ArrowLeftRight, ChartLine, Check, ChevronDown, Columns2, Crosshair, FileText, ListChecks, Loader2, Maximize, Network, PanelRight, Pause, Pin, PinOff, Play, Plus } from 'lucide-react'
import { CustomerGrid } from '@/components/charts/customer-grid'
import { usePlayback } from '@/hooks/use-playback'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { AdoptionChart } from '@/components/charts/adoption-chart'
import { FlowHistogram } from '@/components/charts/flow-histogram'
import { StateFlow } from '@/components/charts/state-flow'
import { DriverDag } from '@/components/charts/driver-dag'
import { DriverImpact } from '@/components/driver-impact'
const ReportView = lazy(() => import('@/components/report-view').then((m) => ({ default: m.ReportView })))
const CompareDialog = lazy(() => import('@/components/compare-dialog').then((m) => ({ default: m.CompareDialog })))
const CommandPalette = lazy(() => import('@/components/command-palette').then((m) => ({ default: m.CommandPalette })))
const TrackRecordDialog = lazy(() => import('@/components/track-record-dialog').then((m) => ({ default: m.TrackRecordDialog })))
import { SidePanel, type ExploreView, type GuideView } from '@/components/side-panel'
import { keyAnswered } from '@/components/market-fields'
import { Badge, VERDICT_WORD } from '@/components/reference-card'
import { referenceResult } from '@/engine/reference'
import { DEFAULT_MARKET } from '@/engine/market'
import { SourceBadge } from '@/components/source-badge'
import { ideaCheckFor } from '@/lib/idea-check'
import { ActionHelp } from '@/components/action-help'
import { InfoTip, TipText } from '@/components/ui/info-tip'
import { Splitter } from '@/components/splitter'
import { CHARTS_MIN, PANEL_MIN, useLayout, type LayoutMode } from '@/hooks/use-layout'
import { Logo } from '@/components/logo'
import { EmptyFrame } from '@/components/charts/empty-frame'
import { DEFAULT_DEPTH, DRIVERS, plainDriver } from '@/engine/drivers'
import type { SeedRange } from '@/engine/types'
import { judgeKey, useWorkbench } from '@/hooks/use-workbench'
import { signalOf } from '@/engine/simulate'
import { disagreement } from '@/engine/agreement'
import { rangeText } from '@/engine/assumptions'
import { cn, pct, signedPts } from '@/lib/utils'

export default function App() {
  const wb = useWorkbench()
  const { s } = wb
  const [view, setView] = useState<'workbench' | 'report'>('workbench')
  const [tab, setTab] = useState('idea')
  const [guideView, setGuideView] = useState<GuideView>('plan')
  const [exploreView, setExploreView] = useState<ExploreView>('watch')
  const [window, setWindow] = useState(30)
  const [ideasOpen, setIdeasOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [trackOpen, setTrackOpen] = useState(false)
  const [leftPane, setLeftPane] = useState<'flow' | 'states' | 'customers'>('flow')
  const [rightPane, setRightPane] = useState<'bars' | 'dag'>('bars')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const layoutRef = useRef<(m: LayoutMode) => void>(() => {})
  // Ctrl+K / Cmd+K opens the command palette. Ctrl+Alt+1/2/3 switch the layout.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
      const m = ({ Digit1: 'split', Digit2: 'charts', Digit3: 'panel' } as const)[e.code as 'Digit1']
      if ((e.ctrlKey || e.metaKey) && e.altKey && m) {
        e.preventDefault()
        layoutRef.current(m)
      }
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [])
  const [zoom, setZoom] = useState<[number, number]>()
  /** Below 1024px only one of results or the side panel shows at a time. */
  const [pane, setPane] = useState<'results' | 'panel'>('results')
  /** From 1024px: charts and panel side by side, charts only or panel only, with draggable sizes. */
  const lay = useLayout()
  const { mode: layoutMode, panelWidth, topShare } = lay.layout
  const gridRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  /** Show the side panel: on narrow screens switch tab; on wide screens leave charts-only mode. */
  const showPanel = () => {
    setPane('panel')
    if (layoutMode === 'charts') lay.setMode('split')
  }
  const showResults = () => {
    setPane('results')
    if (layoutMode === 'panel') lay.setMode('split')
  }
  const clampPanel = (w: number) => {
    const total = gridRef.current?.clientWidth ?? globalThis.innerWidth
    return Math.round(Math.min(total - 48 - CHARTS_MIN, Math.max(PANEL_MIN, w)))
  }
  layoutRef.current = (m) => {
    lay.setMode(m)
    if (m !== 'split') setPane(m === 'charts' ? 'results' : 'panel')
  }
  const currentPanelWidth = () => document.getElementById('side-panel')?.getBoundingClientRect().width ?? PANEL_MIN

  const r = s.result
  const lastDay = r?.config.days ?? 30
  const pb = usePlayback(lastDay)
  // Changing the inputs draws the last full Run faintly behind the new line, so each change shows what it moved.
  const ghost = r && r.quick && s.anchor && s.anchor !== r ? s.anchor.series.map(({ day, p50 }) => ({ day, p50 })) : undefined
  const moved = r && ghost && s.anchor ? r.final.p50 - s.anchor.final.p50 : undefined
  // The what-if belongs to one result; a new run hides it.
  const whatIf = s.whatIf && s.whatIf.forRun === r ? s.whatIf : undefined
  const active = s.savedRuns.find((x) => x.id === s.activeRunId)
  /** No result and nothing running: the charts show empty frames. */
  const empty = !r && !s.running

  // After each Run press, open the plan: it is what to do with the new result. Slider runs don't move the page.
  useEffect(() => {
    if (!s.runsByUser) return
    setTab('plan')
    setGuideView('plan')
  }, [s.runsByUser])


  /** Open the Idea tab at the first key question that is still empty, and put the cursor on it. */
  const openKeyQuestions = () => {
    setTab('idea')
    showPanel()
    // The tab and pane mount first; then find the first group with nothing picked.
    setTimeout(() => {
      const groups = [...document.querySelectorAll<HTMLElement>('[data-testid="key-questions"] [role="radiogroup"]')]
      const empty = groups.find((g) => !g.querySelector('[aria-checked="true"]')) ?? groups[0]
      empty?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      empty?.querySelector<HTMLElement>('[role="radio"]')?.focus({ preventScroll: true })
    }, 60)
  }

  /** Start a new idea. An unsaved result would be lost, so ask first. */
  const startNewIdea = () => {
    if (r && !s.activeRunId && !wb.isSample && !globalThis.confirm('Start a new idea? The current result is not saved (Save run saves it) and will be cleared.')) return false
    wb.newIdea()
    setTab('idea')
    // Put the cursor in the first field; it mounts after the tab switch.
    setTimeout(() => document.getElementById('ideaName')?.focus(), 0)
    return true
  }

  // Escape closes the saved-runs menu and returns focus to its button.
  useEffect(() => {
    if (!ideasOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setIdeasOpen(false)
      document.getElementById('ideas-trigger')?.focus()
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [ideasOpen])

  /** Save run: a full result that isn't saved yet. A saved run is detached when a new result comes in. */
  const saveBlocked = !r ? 'Run first' : s.activeRunId ? 'This run is already saved' : r.quick ? 'Press Run first: a slider preview skips the checks a saved run needs' : undefined
  const saveRun = () => void wb.save()

  // Chart view controls: in the header on wide screens, above the chart on narrower ones.
  const viewControls = (
    <>
      {[7, 14, 30].map((w) => (
        <button
          key={w}
          type="button"
          onClick={() => {
            setWindow(w)
            setZoom(undefined)
          }}
          aria-pressed={window === w}
          className={cn('num h-7 min-w-8 shrink-0 rounded px-2 text-[12px] font-medium', window === w ? 'bg-tv-blue-tint text-tv-blue' : 'text-tv-ink-2 hover:bg-tv-panel')}
        >
          {w} days
        </button>
      ))}
    </>
  )

  const tools = (side: 'right' | 'bottom') => (
    <>
      <Tool side={side} icon={Crosshair} label="Point at the chart to read a day · drag to zoom" active />
      <Tool side={side} icon={Network} label="Causal driver graph" active={rightPane === 'dag'} onClick={() => setRightPane((p) => (p === 'dag' ? 'bars' : 'dag'))} />
      <div className={side === 'right' ? 'my-1 h-px w-6 bg-tv-border' : 'mx-0.5 h-5 w-px bg-tv-border'} />
      <Tool
        side={side}
        icon={Maximize}
        label="Reset zoom"
        onClick={() => setZoom(undefined)}
      />
    </>
  )

  if (view === 'report' && r) {
    return (
      <TooltipProvider delayDuration={300}>
        <Suspense fallback={<div className="grid h-full place-items-center text-[12px] text-tv-ink-3">Loading report…</div>}>
        <ReportView
          brief={s.brief}
          result={r}
          onBack={() => setView('workbench')}
          onSeeDay={(d) => {
            setView('workbench')
            showResults()
            setWindow(30)
            setZoom([Math.max(0, d - 4), Math.min(30, d + 4)])
          }}
          evidence={s.evidence}
          audit={s.audit?.forRun === r ? s.audit : undefined}
          judge={s.judge?.key === judgeKey(s.brief) ? s.judge : undefined}
          run={active}
          runs={s.savedRuns}
        />
        </Suspense>
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div className="grid h-full grid-rows-[48px_auto_minmax(0,1fr)] bg-white text-tv-ink lg:min-h-[600px] lg:grid-rows-[48px_minmax(0,1fr)]">
        <a
          href="#results"
          onClick={(e) => {
            e.preventDefault()
            showResults()
            const el = document.getElementById('results')
            el?.focus()
            el?.scrollIntoView({ block: 'start' })
          }}
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-tv-blue focus:px-3 focus:py-1.5 focus:text-[13px] focus:font-semibold focus:text-white"
        >
          Skip to results
        </a>
        {/* ------------------------------------------------------------ Top bar */}
        <header className="flex min-w-0 items-center gap-1 border-b border-tv-border px-2">
          <Logo />
          <Divider />
          <div className="relative">
            <button
              type="button"
              id="ideas-trigger"
              onClick={() => setIdeasOpen((o) => !o)}
              className="flex h-8 min-w-0 items-center gap-1.5 whitespace-nowrap rounded px-2 text-[13px] font-semibold hover:bg-tv-panel"
              aria-expanded={ideasOpen}
              aria-label={`Saved runs for ${s.brief.ideaName || 'untitled idea'}`}
            >
              <span className="max-w-[9rem] truncate sm:max-w-[14rem]">{s.brief.ideaName.trim() || 'Untitled idea'}</span>
              {wb.isSample && (
                <span className="hidden rounded border border-tv-border bg-tv-panel px-1.5 text-[11px] min-[400px]:inline font-semibold uppercase tracking-wide text-tv-ink-2">
                  Example
                </span>
              )}
              <ChevronDown className="size-3.5 text-tv-ink-3" />
            </button>
            {ideasOpen && (
              <IdeaMenu
                runs={s.savedRuns}
                activeId={s.activeRunId}
                onPick={(run) => {
                  wb.load(run)
                  setIdeasOpen(false)
                }}
                onNew={() => {
                  if (startNewIdea()) setIdeasOpen(false)
                }}
                onCompare={() => {
                  setIdeasOpen(false)
                  setCompareOpen(true)
                }}
                onClose={() => setIdeasOpen(false)}
              />
            )}
          </div>
          <button
            type="button"
            onClick={startNewIdea}
            aria-label="New idea"
            className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 text-[12px] text-tv-ink-2 hover:bg-tv-panel hover:text-tv-ink"
          >
            <Plus className="size-3.5" /> <span className="hidden md:inline">New idea</span>
          </button>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <LayoutSwitch mode={layoutMode} onMode={lay.setMode} />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open commands"
              title="Search every action: run, save, compare, open the report"
              className="hidden h-8 items-center gap-1.5 whitespace-nowrap rounded border border-tv-border px-2 text-[12px] text-tv-ink-2 hover:bg-tv-panel hover:text-tv-ink min-[1280px]:flex"
            >
              Commands <kbd className="rounded bg-tv-panel px-1 text-[11px] text-tv-ink-3">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>
            </button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 border-tv-border text-[12px] shadow-none"
              onClick={() => setTrackOpen(true)}
              aria-label="Track record"
              title="Your real test counts against what each saved run predicted"
            >
              <ListChecks /> <span className="hidden xl:inline">Track record</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 border-tv-border text-[12px] shadow-none"
              disabled={!r}
              onClick={() => setView('report')}
              aria-label="Open report"
              title="The full report, which you can print or save as a PDF"
            >
              <FileText /> <span className="hidden md:inline">Open report</span>
            </Button>
            <Button
              size="sm"
              className="h-8 bg-tv-blue text-[12px] hover:bg-tv-blue-hover"
              disabled={!!saveBlocked}
              onClick={saveRun}
              title={saveBlocked ?? 'Save this run to Saved runs, so you can reopen it and compare it with other runs'}
            >
              Save run
            </Button>
          </div>
        </header>

        {/* ------------------------------------------- Pane switch, under 1024px */}
        <div role="tablist" aria-label="Workbench view" className="flex border-b border-tv-border bg-white lg:hidden">
          {(
            [
              ['results', 'Results'],
              ['panel', 'Idea, data & guide'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pane === id}
              onClick={() => setPane(id)}
              className={cn(
                'flex h-10 flex-1 items-center justify-center gap-1.5 border-b-2 text-[13px] font-medium',
                pane === id ? 'border-tv-blue text-tv-ink' : 'border-transparent text-tv-ink-3',
              )}
            >
              {label}
              {id === 'results' && r && (
                <span className="num rounded-sm bg-tv-blue-tint px-1.5 text-[11px] text-tv-blue">
                  {actionName(r.verdict.action)} · {pct(r.final.p50, 0)}
                </span>
              )}
            </button>
          ))}
        </div>

        <div
          ref={gridRef}
          data-layout={layoutMode}
          className={cn(
            'relative grid min-h-0 grid-cols-[minmax(0,1fr)]',
            // Wide screens: the panel width is a CSS variable the splitter sets; charts-only and panel-only drop a column.
            layoutMode === 'split' && 'lg:grid-cols-[48px_minmax(0,1fr)_var(--panel-w)]',
            layoutMode === 'charts' && 'lg:grid-cols-[48px_minmax(0,1fr)]',
            layoutMode === 'panel' && 'lg:grid-cols-[minmax(0,1fr)]',
          )}
          // A saved width is re-limited here, so a width saved on a big screen can't squeeze the charts on a small one.
          style={{ '--panel-w': `clamp(${PANEL_MIN}px, ${panelWidth ? `${panelWidth}px` : '32%'}, max(${PANEL_MIN}px, calc(100% - ${48 + CHARTS_MIN}px)))` } as React.CSSProperties}
        >
          {/* ------------------------------------------------------- Tool rail */}
          <nav aria-label="Chart tools" className={cn('hidden flex-col items-center gap-1 border-r border-tv-border py-2', layoutMode !== 'panel' && 'lg:flex')}>
            {tools('right')}
          </nav>

          {/* ------------------------------------------------------- Center */}
          <main
            id="results"
            tabIndex={-1}
            aria-label="Results"
            ref={mainRef}
            className={cn(
              'outline-none',
              // Hidden elements take no grid track, so xl (no toolbar row) needs one row fewer.
              'relative min-h-0 flex-col overflow-y-auto [&>*]:shrink-0 lg:[&>*]:shrink lg:overflow-visible',
              empty ? 'lg:grid-rows-[auto_minmax(0,1fr)]' : 'lg:grid-rows-[auto_auto_auto_minmax(0,var(--top))_minmax(0,var(--bottom))]',
              pane === 'results' ? 'flex' : 'hidden',
              layoutMode === 'panel' ? 'lg:hidden' : 'lg:grid',
            )}
            style={{ '--top': `${topShare}fr`, '--bottom': `${1 - topShare}fr` } as React.CSSProperties}
          >
            {r || s.running ? (
              <Readout wb={wb} onOpenIdea={openKeyQuestions} />
            ) : (
              <ExampleBar
                onUse={wb.loadExample}
                onWrite={() => {
                  setTab('idea')
                  showPanel()
                  // The field mounts after the tab or pane switch.
                  setTimeout(() => document.getElementById('ideaName')?.focus(), 0)
                }}
              />
            )}
            {empty ? <EmptyState /> : (<>
            <div>
            {/* Inputs changed since the shown run: say so up here, where the numbers are, not only beside the Run button. */}
              {r && (wb.inputsChanged || r.quick) && !s.running && (
                <div role="status" data-testid="stale-banner" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#F0C36D] bg-[#FFF9EE] px-3 py-1.5 text-[12px] text-[#6B4300]">
                  {wb.inputsChanged ? (
                    <>
                      <span className="font-semibold">{s.previewPending ? 'Updating the preview…' : 'These numbers are from your last run.'}</span>
                      <span>{s.previewPending ? 'The chart follows your change in a moment.' : 'You changed the inputs since. Press Run to update them.'}</span>
                    </>
                  ) : (
                    <>
                      <span className="font-semibold" data-testid="preview-banner">Live preview.</span>
                      <span>
                        The chart follows your changes
                        {moved !== undefined && Math.abs(moved) >= 0.005 && s.anchor && (
                          <>
                            {' '}
                            (<span className="num font-semibold" data-testid="preview-delta">{signedPts(moved, 0)}</span> on day {lastDay} against your last full run: {pct(s.anchor.final.p50, 0)} → {pct(r.final.p50, 0)})
                          </>
                        )}
                        . The plan, checks and a saved prediction come from a full Run.
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void wb.runAll()}
                    className="ml-auto min-h-7 rounded border border-[#D9A23F] bg-white px-2.5 text-[12px] font-medium text-[#6B4300] hover:bg-[#FFF3DC]"
                  >
                    Run now
                  </button>
                </div>
              )}
            </div>
            {/* Chart controls move here from the header below 1280px; tools join them below 1024px. */}
            <div role="toolbar" aria-label="Chart view" className="flex flex-wrap items-center gap-1 border-b border-tv-border px-2 py-1">
              {viewControls}
              {r && (
                <>
                  <span className="mx-1 h-5 w-px bg-tv-border" />
                  <button
                    type="button"
                    data-testid="play"
                    onClick={() => (pb.playing ? pb.pause() : pb.play())}
                    aria-label={pb.playing ? 'Pause the replay' : 'Replay the run day by day'}
                    title="Replay the finished run day by day. It only reveals numbers that already exist."
                    className="flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-tv-blue hover:bg-tv-panel"
                  >
                    {pb.playing ? <Pause className="size-3.5 fill-current" /> : <Play className="size-3.5 fill-current" />}
                    {pb.playing ? 'Pause' : 'Replay'}
                  </button>
                  <input
                    type="range"
                    aria-label="Day of the replay"
                    min={0}
                    max={lastDay}
                    value={pb.day ?? lastDay}
                    onChange={(e) => pb.seek(Number(e.target.value))}
                    className="h-7 w-24 accent-[var(--color-tv-blue)] sm:w-32"
                  />
                  <span className="num w-12 text-[11px] text-tv-ink-2" data-testid="play-day">Day {pb.day ?? lastDay}</span>
                  {pb.day !== undefined && !pb.playing && (
                    <button type="button" onClick={pb.reset} className="h-7 rounded px-1.5 text-[11px] text-tv-ink-2 hover:bg-tv-panel hover:text-tv-ink">
                      Show all
                    </button>
                  )}
                  <span className="mx-1 h-5 w-px bg-tv-border" />
                  {s.pinned ? (
                    <button type="button" data-testid="unpin" onClick={() => wb.pin(false)} className="flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-[#B26A00] hover:bg-tv-panel" title="Remove scenario A from the chart">
                      <PinOff className="size-3.5" /> Clear A
                    </button>
                  ) : (
                    <button type="button" data-testid="pin" onClick={() => wb.pin(true)} className="flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-tv-blue hover:bg-tv-panel" title="Keep this line on the chart as A, change something, and see the two side by side">
                      <Pin className="size-3.5" /> Pin as A
                    </button>
                  )}
                  {s.pinned && (
                    <span className="num text-[11px] text-tv-ink-2" data-testid="pin-compare">
                      A: {pct(s.pinned.p50, 0)} · {actionName(s.pinned.action)} → now {pct(r.final.p50, 0)} · {actionName(r.verdict.action)}
                    </span>
                  )}
                </>
              )}
              {r && (
                <span className="ml-auto hidden pr-2 text-[11px] text-tv-ink-3 md:inline" data-testid="summary-spans">
                  Real test: {plan(s.brief, r).test.days} days · Chart: 30-day simulation
                </span>
              )}
              <div className="ml-auto flex items-center gap-0.5 lg:hidden">{tools('bottom')}</div>
            </div>
            <section aria-label="Adoption chart" className="relative h-[min(52vh,440px)] min-h-[260px] shrink-0 border-b border-tv-border lg:h-auto lg:min-h-0">
              <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap items-center gap-x-3 text-[11px] text-tv-ink-2">
                <span className="font-semibold text-tv-ink">Simulated customers still using or paying</span>
                <Legend color="bg-tv-blue" label="middle case" />
                {r?.markers.some((m) => m.kind === 'W') && <span className="flex items-center gap-1"><span className="grid size-3.5 place-items-center rounded-full border border-tv-indigo text-[9px] font-semibold text-tv-indigo">W</span> word-of-mouth peak (day {r.markers.find((m) => m.kind === 'W')?.day})</span>}
                <Legend color="bg-tv-blue/20" label="range from random variation" box />
                {whatIf && <Legend color="border-tv-indigo" label={`What if: ${whatIf.label}`} dashed />}
                {ghost && <Legend color="border-tv-ink-3" label="your last full run" dashed />}
                {s.pinned && <Legend color="border-[#B26A00]" label="pinned A" />}
                <span className="text-tv-ink-3" data-testid="not-a-forecast">Rules you can change, not a forecast</span>
              </div>
              {r ? (
                <div className={cn('h-full pt-6 transition-opacity', s.running && 'opacity-60')}>
                  <AdoptionChart
                    key={window}
                    result={r}
                    window={window}
                    showBands
                    zoom={zoom}
                    onZoom={setZoom}
                    whatIf={whatIf}
                    ghost={ghost}
                    pinned={s.pinned?.series}
                    playDay={pb.day}
                  />
                </div>
              ) : empty ? (
                <div className="h-full pt-6">
                  <EmptyFrame window={window} yTicks={[0, 0.05, 0.1, 0.15]} yLabel={(v) => `${Math.round(v * 100)}%`} />
                </div>
              ) : (
                <EmptyChart />
              )}
              {/* Drag to share height between the adoption chart and the two charts below. */}
              <Splitter
                orientation="horizontal"
                className="bottom-0"
                label="Resize adoption chart"
                value={topShare * 100}
                onDrag={(y) => {
                  const box = mainRef.current?.getBoundingClientRect()
                  const chart = mainRef.current?.querySelector('[aria-label="Adoption chart"]')?.getBoundingClientRect()
                  if (!box || !chart) return
                  // The share of the space below the readout and toolbar.
                  lay.setTopShare((y - chart.top) / (box.bottom - chart.top))
                }}
                onStep={(d) => lay.setTopShare(topShare + d * 0.025)}
                onReset={() => lay.setTopShare(undefined)}
              />
            </section>
            <div className="grid shrink-0 grid-cols-1 md:grid-cols-2 lg:min-h-0">
              <section aria-label="Cohort flow" className="flex h-[300px] min-h-0 flex-col border-b border-tv-border md:border-r md:border-b-0 lg:h-auto">
                <PaneTitle
                  title={leftPane === 'flow' ? 'New active vs stopped per day' : leftPane === 'states' ? 'Where profiles are each day' : 'Each customer, on the replay day'}
                  meta={leftPane === 'flow' ? 'mean per day · 5D MA' : leftPane === 'states' ? 'share of profiles' : 'one dot per customer'}
                  views={[
                    { id: 'flow', label: 'Net flow' },
                    { id: 'states', label: 'States' },
                    { id: 'customers', label: 'Dots' },
                  ]}
                  view={leftPane}
                  onView={(v) => setLeftPane(v as 'flow' | 'states' | 'customers')}
                />
                <div className="min-h-0 flex-1 px-1 pb-1">
                  {r ? (
                    leftPane === 'flow' ? (
                      <FlowHistogram result={r} window={window} zoom={zoom} />
                    ) : leftPane === 'states' ? (
                      <StateFlow result={r} window={window} zoom={zoom} />
                    ) : (
                      <CustomerGrid result={r} day={pb.day ?? lastDay} />
                    )
                  ) : (
                    empty && <EmptyFrame window={window} from={leftPane === 'flow' ? 1 : 0} />
                  )}
                </div>
              </section>
              <section aria-label="Driver impact" className="flex h-[420px] min-h-0 flex-col lg:h-auto">
                <PaneTitle
                  title={rightPane === 'bars' ? 'What moves the result' : 'How the drivers connect'}
                  views={[
                    { id: 'bars', label: 'Impact' },
                    { id: 'dag', label: 'Graph' },
                  ]}
                  view={rightPane}
                  onView={(v) => setRightPane(v as 'bars' | 'dag')}
                  info={
                    rightPane === 'bars' ? (
                      <>
                        <p>Each number is how many points of day-30 active share a driver accounts for, found by turning that driver off on its own.</p>
                        <p className="mt-1.5">Because each is tested on its own, the effects overlap and don't add up to P50.</p>
                        <p className="mt-1.5">The sliders re-run the simulation with a driver weakened (0×) or doubled (2×).</p>
                      </>
                    ) : (
                      <>
                        <p>Click a driver to adjust its sensitivity.</p>
                        <p className="mt-1.5">Numbers are points of day-30 active share. Thicker lines mean a stronger effect. Blue helps adoption, red hurts it.</p>
                      </>
                    )
                  }
                />
                <div className="min-h-0 flex-1">
                  {empty && <EmptyDrivers />}
                  {r &&
                    (rightPane === 'bars' ? (
                      <DriverImpact
                        drivers={r.drivers.map((d) => ({ ...d, sensitivity: s.sensitivity[d.id] ?? 1 }))}
                        onSensitivity={wb.setSensitivity}
                        onReset={wb.resetSensitivity}
                      />
                    ) : (
                      <DriverDag
                        drivers={r.drivers.map((d) => ({ ...d, sensitivity: s.sensitivity[d.id] ?? 1 }))}
                        onSensitivity={wb.setSensitivity}
                        onReset={wb.resetSensitivity}
                      />
                    ))}
                </div>
              </section>
            </div>
            </>)}
          </main>

          {/* ------------------------------------------------------- Right panel */}
          <aside
            id="side-panel"
            aria-label="Idea, data and guide"
            className={cn(
              'relative min-h-0 border-tv-border bg-tv-panel',
              pane === 'panel' ? 'block' : 'hidden',
              layoutMode === 'charts' ? 'lg:hidden' : 'lg:block',
              layoutMode === 'split' && 'lg:border-l',
            )}
          >
            {layoutMode === 'split' && (
              <Splitter
                orientation="vertical"
                className="left-0"
                label="Resize side panel"
                value={((panelWidth ?? currentPanelWidth()) / (gridRef.current?.clientWidth || 1)) * 100}
                // Dragging left widens the panel: its width is the distance from the pointer to the right edge.
                onDrag={(x) => lay.setPanelWidth(clampPanel((gridRef.current?.getBoundingClientRect().right ?? globalThis.innerWidth) - x))}
                onStep={(d) => lay.setPanelWidth(clampPanel(currentPanelWidth() - d * 24))}
                onReset={() => lay.setPanelWidth(undefined)}
              />
            )}
            <SidePanel wb={wb} tab={tab} onTab={setTab} guideView={guideView} onGuideView={setGuideView} exploreView={exploreView} onExploreView={setExploreView} onOpenRecord={() => setTrackOpen(true)} />
          </aside>
        </div>
      </div>

      <Suspense fallback={null}>
        {compareOpen && <CompareDialog open={compareOpen} onOpenChange={setCompareOpen} runs={s.savedRuns} activeId={s.activeRunId} />}
        {trackOpen && (
          <Suspense fallback={null}>
            <TrackRecordDialog open={trackOpen} onOpenChange={setTrackOpen} runs={s.savedRuns} />
          </Suspense>
        )}
        {paletteOpen && (
          <CommandPalette
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            commands={[
              { id: 'run', label: 'Run simulation', hint: 'Run once with the current inputs', run: () => wb.runAll() },
              { id: 'new', label: 'New idea', run: () => void startNewIdea() },
              { id: 'prices', label: 'Check 7 prices', run: () => (wb.checkPrices(), setTab('idea'), showPanel()) },
              { id: 'evidence', label: 'Find market evidence', disabled: s.apiStatus?.firecrawl && s.apiStatus.ai ? undefined : 'Needs server keys', run: () => (void wb.fetchEvidence(false), setTab('idea'), showPanel()) },
              { id: 'graph', label: 'Show causal driver graph', hint: 'Offer → drivers → awareness, trial, activation, paid, retention', disabled: r ? undefined : 'Run first', run: () => (setRightPane('dag'), showResults()) },
      { id: 'assumptions', label: 'Show assumptions', hint: 'Every number and where it comes from', run: () => (setTab('explore'), setExploreView('assumptions'), showPanel()) },
              { id: 'save', label: 'Save run', hint: 'Add this run to Saved runs', disabled: saveBlocked, run: saveRun },
              { id: 'compare', label: 'Compare runs', hint: 'Two saved runs side by side', disabled: s.savedRuns.length >= 2 ? undefined : 'Save two runs first', run: () => setCompareOpen(true) },
              { id: 'record', label: 'Track record', hint: 'Your real test counts against what each run predicted', run: () => setTrackOpen(true) },
              { id: 'pin', label: s.pinned ? 'Clear pinned scenario A' : 'Pin this run as scenario A', hint: 'Keep this line on the chart while you change inputs', disabled: r ? undefined : 'Run first', run: () => wb.pin(!s.pinned) },
              { id: 'replay', label: 'Replay the run day by day', hint: 'Plays back the finished run; it never changes a number', disabled: r ? undefined : 'Run first', run: () => (pb.playing ? pb.pause() : pb.play()) },
        { id: 'report', label: 'Open report', hint: 'Print it or save it as a PDF', disabled: r ? undefined : 'Run first', run: () => setView('report') },
              { id: 'guide', label: 'Ask a question about this run', run: () => (setTab('explore'), setExploreView('ask'), showPanel()) },
              { id: 'watch', label: 'Open customers', hint: 'Each simulated customer, their moves and contacts', run: () => (setTab('explore'), setExploreView('watch'), showPanel()) },
              {
                id: 'talk',
                label: 'Open a customer who changed state',
                hint: 'Their card shows what they did, why each move happened and the contacts behind it',
                disabled: r ? undefined : 'Run first',
                run: () => {
                  const p = r?.profiles.find((x) => x.log.length > 1) ?? r?.profiles[0]
                  if (p) wb.focusProfile(p.id)
                  setTab('explore')
                  setExploreView('watch')
                  showPanel()
                },
              },
              {
                id: 'whatif',
                label: 'What if from day…',
                hint: 'Change price or channel partway through, on the same seeds',
                disabled: !r ? 'Run first' : !r.config.market ? 'This run has no market inputs' : undefined,
                run: () => {
                  setTab('plan')
                  setGuideView('try')
                  showPanel()
                  requestAnimationFrame(() => {
                    const el = document.getElementById('what-if')
                    // It sits under Details in "Make it a go"; open that first.
                    const fold = el?.closest('details')
                    if (fold) fold.open = true
                    el?.scrollIntoView({ block: 'nearest' })
                  })
                },
              },
              ...[7, 14, 30].map((w) => ({ id: `w${w}`, label: `Show ${w} days`, run: () => (setWindow(w), setZoom(undefined)) })),
              { id: 'layout-split', label: 'Layout: charts and panel', hint: 'Ctrl+Alt+1', run: () => lay.setMode('split') },
              { id: 'layout-charts', label: 'Layout: charts only', hint: 'Ctrl+Alt+2', run: () => (lay.setMode('charts'), setPane('results')) },
              { id: 'layout-panel', label: 'Layout: panel only', hint: 'Ctrl+Alt+3', run: () => (lay.setMode('panel'), setPane('panel')) },
              { id: 'layout-reset', label: 'Reset layout and sizes', run: () => lay.reset() },
            ]}
          />
        )}
      </Suspense>
    </TooltipProvider>
  )
}

/* -------------------------------------------------------------------------- */

function Readout({ wb, onOpenIdea }: { wb: ReturnType<typeof useWorkbench>; onOpenIdea: () => void }) {
  const { s } = wb
  const r = s.result
  // Below 1024px the strip took five rows before the chart. The action, P50 and range stay; the rest
  // sits behind one button. Wide screens show everything.
  const [more, setMore] = useState(false)
  const extraCount = r ? (r.assumptionRange ? 1 : 0) + (r.baseline || r.aiWhatIf ? 1 : 0) : 0
  const extra = cn(!more && 'max-lg:hidden')
  const { shown: check, judge } = ideaCheckFor(s.brief, s.judge)
  const answered = keyAnswered(s.brief.market ?? DEFAULT_MARKET)
  // What changed since the last saved run of this idea: the verdict, if it moved.
  const last = s.savedRuns.find((x) => x.id !== s.activeRunId && x.brief.ideaName.trim() === s.brief.ideaName.trim() && x.brief.ideaName.trim() !== '')
  const was = last ? referenceResult(last.brief.market ?? DEFAULT_MARKET).verdict : undefined
  const moved = last && was && was !== check.verdict ? { was, date: new Date(last.createdAt).toLocaleDateString() } : undefined
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-b border-tv-border px-3 py-1.5 text-[12px]">
      {r ? (
        <>
          <span className="flex items-center gap-1.5" data-testid="readout-check">
            <TipText label="About the idea check" tip={`Idea check: ${check.good} of ${check.cases} real launches with this verdict scaled. Measured on launches it was not fitted on. It is the better-measured of the two signals in this strip.`} className="inline-flex"><Badge v={check.verdict} big /></TipText>
            <SourceBadge kind="measured" />
          </span>
          {/* Every action ends in the same 14-day test, so this is the test to run, not a verdict. It is drawn lighter than the idea check. */}
          <TipText label="Why this next step" tip={`Suggested from fixed rules. It is the test to run, not a verdict on the idea. ${r.verdict.reason}`} className="rounded-full border border-tv-border bg-white px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-tv-ink">
            Next step: {actionName(r.verdict.action)}
          </TipText>
          <ActionHelp current={r.verdict.action} className="-ml-3" />
          {disagreement(r.verdict.action, check.verdict) && (
            <TipText label="The simulation and the idea check disagree" tip={disagreement(r.verdict.action, check.verdict)!} className="inline-flex" data-testid="disagree">
              <span className="rounded border border-[#F2D7A6] bg-[#FFF4E0] px-1.5 py-px text-[11px] font-semibold text-[#8A5300]">Simulation and idea check disagree: weigh the idea check more</span>
            </TipText>
          )}
          <SourceBadge kind="simulated" className="-ml-2" />
          <TipText
            label="About the simulated number"
            className="flex flex-wrap items-baseline gap-x-1.5 lg:whitespace-nowrap"
            data-testid="readout-sim"
            tip={`Median share of simulated customers using or paying on day 30 across seeds: ${pct(r.final.p50, 0)} (${signedPts(r.final.p50 - r.final.day7, 0)} since day 7). Random variation alone: 80% of seeds end between ${pct(r.final.p10, 0)} and ${pct(r.final.p90, 0)}. ${
              r.assumptionRange
                ? `The range shown also lets every hand-set rate be off by up to about ×1.5, so it is wider: ${pct(r.assumptionRange.p10, 0)} to ${pct(r.assumptionRange.p90, 0)}. The ×1.5 is itself a guess.`
                : 'This preview shows random variation only, which is narrower than the real doubt about the hand-set rates. A full Run adds that.'
            }`}
          >
            <span className="text-tv-ink-3">Simulated: about</span>
            <span className="num font-semibold text-tv-ink">{Math.round(r.final.p50 * 100)} in 100</span>
            <span className="text-tv-ink-3">still using it on day 30, likely</span>
            <span className="num font-semibold text-tv-ink" data-testid="headline-range">
              {r.assumptionRange
                ? `${Math.round(Math.min(r.assumptionRange.p10, r.final.p10) * 100)} to ${Math.round(Math.max(r.assumptionRange.p90, r.final.p90) * 100)}`
                : `${Math.round(r.final.p10 * 100)} to ${Math.round(r.final.p90 * 100)}`}
            </span>
            <span className="text-tv-ink-3" data-testid="range-basis">{r.assumptionRange ? '(if the rates are off by up to ×1.5)' : '(random variation only)'}</span>
          </TipText>
          {r.assumptionRange && (
            <Kv
              className={extra}
              k="If the guesses are off"
              v={`${actionName(r.verdict.action)} in ${r.assumptionRange.actions[r.verdict.action] ?? 0} of ${r.assumptionRange.draws}`}
              extraTitle={rangeText(r)}
              neutral
            />
          )}
          {r.baseline && (
            <Kv
              className={extra}
              k="Baseline"
              v={pct(r.baseline.p50, 0)}
              extra={`AI ${signedPts(r.final.p50 - r.baseline.p50, 0)}`}
              extraTitle={`Same setup without the AI review: ${pct(r.baseline.p50, 0)}, ${actionName(r.baseline.action)}. ${pairText(r.baseline.pairs, 'The AI review')}`}
              up={r.final.p50 >= r.baseline.p50}
              tag={r.baseline.pairs ? signalTag(r.baseline.pairs) : undefined}
            />
          )}
          {r.aiWhatIf && (
            <Kv
              className={extra}
              k="If the AI is right"
              v={pct(r.aiWhatIf.p50, 0)}
              extra={`AI ${signedPts(r.aiWhatIf.p50 - r.final.p50, 0)}`}
              extraTitle={`The same seeds with the AI review's changes: ${pct(r.aiWhatIf.p50, 0)}, ${actionName(r.aiWhatIf.action)}. A what-if only: the result, the action and the pass marks come from the rules. ${pairText(r.aiWhatIf.pairs, 'The AI review')}`}
              up={r.aiWhatIf.p50 >= r.final.p50}
              tag={signalTag(r.aiWhatIf.pairs)}
            />
          )}
          {answered < 3 && !judge && (
            <button type="button" onClick={onOpenIdea} className="min-h-7 text-left text-[11px] font-medium text-tv-blue hover:underline">
              Idea check: {3 - answered} key question{3 - answered === 1 ? '' : 's'} still empty. Answer to sharpen it
            </button>
          )}
          {moved && (
            <span className="text-[11px] font-medium text-tv-blue" data-testid="check-moved">
              Idea check was {VERDICT_WORD[moved.was]} in your saved run of {moved.date}
            </span>
          )}
          {extraCount > 0 && <button
            type="button"
            onClick={() => setMore((m) => !m)}
            aria-expanded={more}
            className="min-h-6 rounded px-1.5 text-[11px] font-medium text-tv-blue hover:bg-tv-panel lg:hidden"
          >
            {more ? 'Fewer numbers' : `${extraCount} more number${extraCount === 1 ? '' : 's'}`}
          </button>}
        </>
      ) : (
        <span className="text-tv-ink-3">No run yet</span>
      )}
      {s.running && (
        <span className="ml-auto flex items-center gap-1.5 text-[11px] text-tv-blue">
          <Loader2 className="size-3 animate-spin" />
          <span className="num">{Math.round(s.progress * 100)}%</span>
        </span>
      )}
    </div>
  )
}

/** Plain words for a same-seed comparison, used in tooltips. */
function pairText(p: SeedRange | undefined, what: string) {
  if (!p) return ''
  const sig = signalOf(p)
  const range = `Per seed: ${signedPts(p.min, 0)} to ${signedPts(p.max, 0)} across ${p.n} seeds.`
  if (sig === 'noise') return `${range} ${what} is within run-to-run noise, so treat it as no real change.`
  if (sig === 'mixed') return `${range} Seeds disagree on direction, so the effect is not reliable.`
  return `${range} Every seed moved the same way.`
}
function signalTag(p: SeedRange) {
  const sig = signalOf(p)
  return sig === 'consistent' ? undefined : sig === 'noise' ? 'no real change' : 'mixed'
}

function Kv({ k, v, extra, extraTitle, up, color, tag, neutral, className }: { k: string; v: string; extra?: string; extraTitle?: string; up?: boolean; color?: boolean; tag?: string; neutral?: boolean; className?: string }) {
  return (
    <TipText label={`About ${k}`} tip={extraTitle ?? k} className={cn('flex items-baseline gap-1.5 whitespace-nowrap', !extraTitle && 'cursor-auto', className)}>
      <span className="text-tv-ink-3">{k}</span>
      <span className={cn('num font-semibold', tag ? 'text-tv-ink-2' : color ? (up ? 'text-tv-up' : 'text-tv-down') : 'text-tv-ink')}>{v}</span>
      {extra && <span className={cn('num text-[11px]', tag || neutral ? 'text-tv-ink-3' : up ? 'text-tv-up' : 'text-tv-down')}>({extra})</span>}
      {tag && <span className="rounded-sm bg-tv-panel px-1 text-[11px] text-tv-ink-3">{tag}</span>}
    </TipText>
  )
}

function PaneTitle({
  title,
  meta,
  views,
  view,
  onView,
  info,
}: {
  title: string
  meta?: string
  views?: Array<{ id: string; label: string }>
  view?: string
  onView?: (v: string) => void
  /** A note shown from an "i" next to the title, instead of taking room in the pane. */
  info?: React.ReactNode
}) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-[11px] lg:h-7">
      <span className="truncate font-semibold text-tv-ink">{title}</span>
      {info && (
        <InfoTip label={`About ${title}`} align="start" className="-mx-1.5">
          {info}
        </InfoTip>
      )}
      {meta && <span className="hidden shrink-0 text-tv-ink-3 2xl:inline">{meta}</span>}
      {views && (
        <span className="ml-auto flex shrink-0 gap-0.5" role="group" aria-label={`${title} view`}>
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => onView?.(v.id)}
              className={cn('rounded px-1.5 py-1 font-medium', view === v.id ? 'bg-tv-blue-tint text-tv-blue' : 'text-tv-ink-3 hover:text-tv-ink')}
            >
              {v.label}
            </button>
          ))}
        </span>
      )}
    </div>
  )
}

function Legend({ color, label, box, dashed }: { color: string; label: string; box?: boolean; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1">
      {dashed ? (
        <span className={cn('w-4 border-t-2 border-dashed', color)} />
      ) : (
        <span className={cn(box ? 'h-2.5 w-3 rounded-[1px]' : 'h-0.5 w-4', color)} />
      )}
      {label}
    </span>
  )
}

function Divider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-tv-border" />
}

/** Wide-screen layout: charts and panel, charts only, or panel only. Narrow screens use the tabs instead. */
function LayoutSwitch({ mode, onMode }: { mode: LayoutMode; onMode: (m: LayoutMode) => void }) {
  const opts = [
    { id: 'split', label: 'Charts and panel', key: '1', Icon: Columns2 },
    { id: 'charts', label: 'Charts only', key: '2', Icon: ChartLine },
    { id: 'panel', label: 'Panel only', key: '3', Icon: PanelRight },
  ] as const
  return (
    <div role="radiogroup" aria-label="Layout" className="hidden items-center rounded-md bg-[#F0F3FA] p-0.5 lg:flex">
      {opts.map(({ id, label, key, Icon }) => (
        <Tooltip key={id}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="radio"
              aria-checked={mode === id}
              aria-label={label}
              onClick={() => onMode(id)}
              className={cn(
                'grid size-7 place-items-center rounded-[5px] transition-colors',
                mode === id ? 'bg-white text-tv-blue shadow-[0_1px_2px_rgba(19,23,34,0.12)]' : 'text-tv-ink-2 hover:text-tv-ink',
              )}
            >
              <Icon className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            {label} <kbd className="num ml-1 opacity-70">Ctrl Alt {key}</kbd>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}


function Tool({ icon: Icon, label, active, onClick, side = 'right' }: { icon: typeof Crosshair; label: string; active?: boolean; onClick?: () => void; side?: 'right' | 'bottom' }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={cn(
            'grid size-9 place-items-center rounded transition-colors',
            active ? 'bg-tv-blue-tint text-tv-blue' : 'text-tv-ink-2 hover:bg-tv-panel hover:text-tv-ink',
          )}
        >
          <Icon className="size-[18px]" strokeWidth={1.6} />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}

function EmptyChart() {
  return (
    <div className="grid h-full place-items-center text-[12px]">
      <span className="flex items-center gap-2 text-tv-blue">
        <Loader2 className="size-4 animate-spin" /> Simulating…
      </span>
    </div>
  )
}

/** Before the first run: one calm panel instead of empty chart frames. */
function EmptyState() {
  return (
    <div className="grid place-items-start justify-items-center overflow-y-auto p-6 pt-[14vh]" data-testid="empty-state">
      <div className="max-w-md text-center">
        <h2 className="text-[15px] font-semibold text-tv-ink">Your result will show up here</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-tv-ink-2">Fill in the Idea tab and press Run. It takes about a second and needs no key.</p>
        <ul className="mx-auto mt-3 grid max-w-sm gap-1.5 text-left text-[12px] leading-snug text-tv-ink-2">
          <li><span className="font-semibold text-tv-ink">An idea check</span>, from how 158 real launches like yours turned out.</li>
          <li><span className="font-semibold text-tv-ink">A next step</span> and a test to run with real people.</li>
          <li><span className="font-semibold text-tv-ink">A 30-day chart</span> of simulated customers, with the range it could land in.</li>
          <li><span className="font-semibold text-tv-ink">What moves the result</span>, in plain words.</li>
        </ul>
      </div>
    </div>
  )
}

/** Driver pane before the first run: the drivers a run will test, with no values yet. */
function EmptyDrivers() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid grid-cols-[minmax(0,9.5rem)_1fr_3.5rem] items-center gap-x-3 border-b border-tv-border px-3 py-1 text-[11px] font-medium text-tv-ink-3">
        <span>What affects it</span>
        <span className="text-center">Effect</span>
        <span className="text-right">points</span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {DRIVERS.slice(0, DEFAULT_DEPTH).map((d) => (
          <li key={d.id} className="grid grid-cols-[minmax(0,9.5rem)_1fr_3.5rem] items-center gap-x-3 px-3 py-[5px]">
            <span className="truncate text-[12px] text-tv-ink-3">{plainDriver(d.id, d.label)}</span>
            <span className="relative h-3">
              <span className="absolute inset-y-0 left-1/2 w-px bg-tv-border" />
            </span>
            <span className="num text-right text-[12px] text-tv-neutral">–</span>
          </li>
        ))}
      </ul>
      <p className="shrink-0 border-t border-tv-border px-3 py-1 text-[11px] text-tv-ink-3">Effects appear after a run.</p>
    </div>
  )
}

/** Replaces the readout while there is no result: says so and offers the two ways forward. */
function ExampleBar({ onUse, onWrite }: { onUse: () => void; onWrite: () => void }) {
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-tv-border px-3 py-1.5 text-[12px]">
      <span className="min-w-[min(100%,16rem)] flex-1 text-tv-ink-2">
        <span className="font-semibold text-tv-ink">No run yet.</span> Describe your idea, or try the FixFinder sample to see what a result looks like.
      </span>
      <div className="flex shrink-0 gap-1.5">
        <Button type="button" variant="outline" onClick={onUse} className="h-7 border-tv-border px-2.5 text-[12px] shadow-none">
          <Play className="fill-current" /> Try the example
        </Button>
        <Button type="button" onClick={onWrite} className="h-7 bg-tv-blue px-2.5 text-[12px] font-semibold hover:bg-tv-blue-hover">
          Start my own
        </Button>
      </div>
    </div>
  )
}

function IdeaMenu({
  runs,
  activeId,
  onPick,
  onNew,
  onCompare,
  onClose,
}: {
  runs: ReturnType<typeof useWorkbench>['s']['savedRuns']
  activeId?: string
  onPick: (r: ReturnType<typeof useWorkbench>['s']['savedRuns'][number]) => void
  onNew: () => void
  onCompare: () => void
  onClose: () => void
}) {
  return (
    <>
      <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 cursor-default" onClick={onClose} />
      <div className="absolute left-0 top-9 z-30 w-80 rounded-md border border-tv-border bg-white py-1 shadow-[0_8px_24px_rgba(19,23,34,0.12)]">
        <div className="px-3 py-1.5 text-[11px] font-medium text-tv-ink-3">Saved runs</div>
        {runs.length === 0 && <div className="px-3 pb-2 text-[12px] text-tv-ink-3">No saved runs yet. Click Save run to save one.</div>}
        <ul className="max-h-72 overflow-y-auto">
          {runs.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onPick(r)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-tv-panel"
              >
                <span className="w-28 truncate text-[12px] font-semibold">{r.brief.ideaName.trim() || 'Untitled idea'}</span>
                <span className="flex-1 truncate text-[11px] text-tv-ink-3">
                  {VERDICT_WORD[referenceResult(r.brief.market ?? DEFAULT_MARKET).verdict]} · {actionName(r.result.verdict.action)} · {new Date(r.createdAt).toLocaleDateString()}
                </span>
                <span className="num text-[12px] text-tv-blue">{pct(r.result.final.p50, 0)}</span>
                {r.id === activeId && <Check className="size-3.5 text-tv-blue" />}
              </button>
            </li>
          ))}
        </ul>
        {runs.length >= 2 && (
          <button type="button" onClick={onCompare} className="flex w-full items-center gap-1.5 border-t border-tv-border px-3 py-2 text-[12px] text-tv-blue hover:bg-tv-panel">
            <ArrowLeftRight className="size-3.5" /> Compare runs
          </button>
        )}
        <button type="button" onClick={onNew} className="flex w-full items-center gap-1.5 border-t border-tv-border px-3 py-2 text-[12px] text-tv-blue hover:bg-tv-panel">
          <Plus className="size-3.5" /> New idea
        </button>
      </div>
    </>
  )
}
