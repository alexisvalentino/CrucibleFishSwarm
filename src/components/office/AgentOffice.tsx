import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Check, ChevronRight, CirclePause, CirclePlay, Download, Eye, FileCheck2, FileText, Focus, Gauge, Info, Keyboard, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import type { AgentProfile, AgentWorkStream, CrucibleRunState, IntakeSectionDef, IntakeState } from '../../types'
import { buildTimeline, frameAt, reportFiles, reportState, visibleFiles, waveLabel, workFor, type OfficeEvent } from './model'

interface Props {
  run: CrucibleRunState | null
  agents: AgentProfile[]
  streams: Record<string, AgentWorkStream>
  approval: boolean
  intake: IntakeState | null
  sections: IntakeSectionDef[]
  includeMaya: boolean
  offline: boolean
  disconnected: boolean
  sendingAgent: string | null
  onClose: () => void
  onChat: (id: string) => void
  onWaves: () => void
  onResults: (tab: 'overview' | 'summary' | 'charts' | 'audit') => void
}

const STATIONS: Record<string, { x: number; y: number; room: string; desk: string; accent: string }> = {
  quinn: { x: 14, y: 20, room: 'Research library', desk: 'Market intelligence', accent: '#60a5fa' },
  milo: { x: 34, y: 20, room: 'Calibration lab', desk: 'Product calibration', accent: '#2dd4bf' },
  edie: { x: 66, y: 20, room: 'Writing studio', desk: 'Customer profiles', accent: '#c084fc' },
  ada: { x: 86, y: 20, room: 'Compute lab', desk: 'Simulation engine', accent: '#f87171' },
  maya: { x: 14, y: 50, room: 'Sales desk', desk: 'Funnel & sales', accent: '#fb7185' },
  tin: { x: 50, y: 50, room: 'Command desk', desk: 'Central operations', accent: '#34d399' },
  tess: { x: 86, y: 50, room: 'Release gate', desk: 'QA verification', accent: '#facc15' },
  sage: { x: 14, y: 80, room: 'Strategy room', desk: 'Assumption stress test', accent: '#f472b6' },
  clem: { x: 34, y: 80, room: 'Pilot planning', desk: 'Real-world test plan', accent: '#38bdf8' },
  nico: { x: 66, y: 80, room: 'Design studio', desk: 'Report design', accent: '#94a3b8' },
  vera: { x: 86, y: 80, room: 'Audit bay', desk: 'Quantitative checks', accent: '#fb923c' },
}
const WAVE_COLORS = ['#34d399', '#60a5fa', '#2dd4bf', '#c084fc', '#f87171', '#fb923c', '#facc15']
const EVENT_WORDS: Record<string, string> = {
  start: 'started work', done: 'completed a task', failed: 'hit a failure', handoff: 'handed work over', search: 'started evidence search',
  web: 'found web evidence', local: 'used local research', unverified: 'marked research unverified', fallback: 'used a validated fallback',
  batch: 'opened a persona batch', batchDone: 'finished a persona batch', profiles: 'locked customer profiles', charts: 'rendered charts', stamp: 'entered final QA stamp',
  special: 'started the custom request', specialDone: 'finished the custom request', finish: 'released the run', halt: 'stopped the run', stop: 'kept a checkpoint', resume: 'resumed a checkpoint',
}

function tone(status: ReturnType<typeof workFor>['status']) {
  return status === 'Working' ? 'working' : status === 'Complete' ? 'complete' : status === 'Failed' || status === 'Rework' ? 'failed' : status === 'Not assigned' ? 'optional' : 'waiting'
}
function textFor(event: OfficeEvent, agents: AgentProfile[]) {
  const name = agents.find(agent => agent.id === event.agentId)?.name || event.agentId
  return `${name} ${event.kind === 'handoff' ? 'handed work to the next specialist' : EVENT_WORDS[event.kind] || event.kind}${event.count ? ` · ${event.count}${event.total ? `/${event.total}` : ''}` : ''}`
}

export default function AgentOffice({ run, agents, streams, approval, intake, sections, includeMaya, offline, disconnected, sendingAgent, onClose, onChat, onWaves, onResults }: Props) {
  const [selectedId, setSelectedId] = useState('tin')
  const [cursor, setCursor] = useState<number | null>(null)
  const [speed, setSpeed] = useState(1)
  const [paused, setPaused] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [reduced, setReduced] = useState(false)
  const [roster, setRoster] = useState(false)
  const [guide, setGuide] = useState(false)
  const timeline = useMemo(() => run ? buildTimeline(run) : { events: [], reconstructed: false }, [run])
  const replay = cursor !== null && Boolean(run)
  const replayAvailable = Boolean(run && run.status !== 'running' && timeline.events.length)
  const replayPlaying = replay && !paused
  const liveRunning = !replay && run?.status === 'running'
  const frame = run && cursor !== null ? frameAt(run, timeline.events, cursor) : run
  const selected = agents.find(agent => agent.id === selectedId) || agents[0]
  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id)
  }, [selected, selectedId])
  const selectedWork = selected ? workFor(selected.id, frame, replay ? undefined : streams[selected.id]) : null
  const report = reportState(frame)
  const active = frame?.tasks.filter(task => task.status === 'running').length ?? 0
  const completed = frame?.tasks.filter(task => task.status === 'done').length ?? 0
  const activity = (cursor === null ? timeline.events : timeline.events.slice(0, cursor + 1)).slice(-14).reverse()
  const capturedSections = intake ? sections.filter(section => intake.sections[section.key] === 'captured').length : 0

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const set = () => setReduced(media.matches)
    set(); media.addEventListener?.('change', set)
    return () => media.removeEventListener?.('change', set)
  }, [])
  useEffect(() => {
    if (cursor === null || paused || !replayAvailable) return
    const id = window.setInterval(() => setCursor(value => value === null || value >= timeline.events.length - 1 ? null : value + 1), Math.max(180, 900 / speed))
    return () => window.clearInterval(id)
  }, [cursor, paused, replayAvailable, speed, timeline.events.length])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return }
      if (!replay || event.defaultPrevented || (event.target instanceof HTMLElement && event.target.closest('button, input, select, textarea, a, [contenteditable]'))) return
      if (event.key === ' ' && replay) { event.preventDefault(); setPaused(value => !value) }
      if (event.key === 'ArrowLeft' && timeline.events.length) setCursor(value => Math.max(0, (value ?? timeline.events.length - 1) - 1))
      if (event.key === 'ArrowRight' && timeline.events.length) setCursor(value => Math.min(timeline.events.length - 1, (value ?? -1) + 1))
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  }, [onClose, replay, timeline.events.length])

  const togglePlayback = () => {
    if (liveRunning) { setPaused(value => !value); return }
    if (!run || !timeline.events.length) return
    if (!replay || (cursor !== null && cursor >= timeline.events.length - 1 && paused)) { setCursor(0); setPaused(false); return }
    setPaused(value => !value)
  }
  const showPause = liveRunning ? !paused : replayPlaying
  const playbackLabel = liveRunning ? (paused ? 'Resume motion' : 'Pause motion') : replay ? (showPause ? 'Pause replay' : 'Resume replay') : 'Play replay'
  const recordedWaves = [0, 1, 2, 3, 4, 5, 6].map(wave => ({ wave, index: timeline.events.findIndex(event => event.wave === wave) })).filter(({ index }) => index >= 0)
  const title = replay ? 'Run playback' : 'Agent Office'
  const subtitle = run?.title ?? (approval ? 'Brief ready for approval' : 'No simulation is running')
  const status = frame?.status === 'running' ? `${active} active` : approval ? 'Review needed' : frame?.status === 'completed' ? 'Complete' : frame?.status === 'cancelled' ? 'Stopped' : frame?.status === 'failed' ? 'Failed' : ''

  return <div className="office-shell fixed inset-0 z-[70] grid place-items-center bg-black/80 p-2.5 sm:p-5" role="dialog" aria-modal="true" aria-label={title}>
    <div className="office-window flex h-full max-h-[960px] w-full max-w-[1600px] flex-col overflow-hidden rounded-[22px] border border-[#303747] bg-[#0c1016] text-[#eef2f7] shadow-2xl">
      <header className="office-header flex shrink-0 items-center justify-between gap-3 border-b border-[#222a38] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3"><div className="office-mark grid size-9 shrink-0 place-items-center"><img src="/favicon.svg?v=4" alt="CrucibleFish" className="pixel-art size-6 object-contain" /></div><div className="min-w-0"><div className="flex items-center gap-2"><h1 className="truncate text-sm font-semibold text-white sm:text-base">{title}</h1>{disconnected && <span className="office-pill office-pill-warn">Reconnecting</span>}</div><p className="truncate text-[11px] text-[#8e9aaf] sm:text-xs">{subtitle}</p></div></div>
        <div className="flex shrink-0 items-center gap-1.5">{status && <span className="office-live-dot is-live">{status}</span>}<button type="button" className="office-icon-button" aria-label="Close Agent Office" onClick={onClose}><X /></button></div>
      </header>
      <section className="office-flow" aria-label="Simulation progress">
        <div className="office-run-summary">
          <strong>{frame ? waveLabel(frame.currentWave) : approval ? 'Awaiting approval' : 'Intake'}</strong>
          <span>{frame ? `${completed}/${frame.tasks.length} tasks complete` : `${capturedSections}/${sections.length || 8} sections captured`}</span>
        </div>
        {(liveRunning || replayAvailable) && <div className="office-transport" role="group" aria-label={liveRunning ? 'Office motion' : 'Replay controls'}>
          <button type="button" className="office-transport-play" onClick={togglePlayback} title={playbackLabel} aria-label={playbackLabel}>
            {showPause ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {!replay && <span>{playbackLabel}</span>}
          </button>
          {replay && <>
            <select aria-label="Jump to wave" className="office-transport-wave" value="" onChange={event => { setCursor(Number(event.target.value)); setPaused(true) }}>
              <option value="" disabled>Jump to wave</option>
              {recordedWaves.map(({ wave, index }) => <option key={wave} value={index}>{waveLabel(wave)}</option>)}
            </select>
            <div className="office-transport-position">
              <input aria-label="Replay position" type="range" min={0} max={timeline.events.length - 1} value={cursor ?? 0} onChange={event => { setCursor(Number(event.target.value)); setPaused(true) }} />
              <span>{(cursor ?? 0) + 1}/{timeline.events.length}</span>
            </div>
            <select aria-label="Replay speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
              {[1, 2, 4, 8].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
            </select>
            <button type="button" className="office-transport-exit" onClick={() => { setCursor(null); setPaused(false) }}>Exit replay</button>
          </>}
        </div>}
      </section>
      <div className="office-body flex min-h-0 flex-1">
        <main className="office-stage-wrap relative min-w-0 flex-1 overflow-hidden">
          <div className="office-stage-toolbar absolute left-3 right-3 top-3 z-20 flex items-center justify-between gap-2 sm:left-4 sm:right-4"><span className="office-scene-label">CrucibleFish research studio</span><div className="flex items-center gap-1.5"><button className="office-small-button" type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(.75, value - .1))}>−</button><span className="office-zoom-value">{Math.round(zoom * 100)}%</span><button className="office-small-button" type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(1.35, value + .1))}>+</button><button className="office-small-button office-small-button-wide" type="button" onClick={() => { setZoom(1); setSelectedId('tin') }}><Focus className="size-3" /> Fit</button></div></div>
          <div className={`office-floor ${paused || reduced ? 'is-paused' : ''}`} style={{ '--office-zoom': zoom } as CSSProperties}>
            <div className="office-floor-grid" /><div className="office-window-light office-window-light-a" /><div className="office-window-light office-window-light-b" />
            {agents.map((agent, agentIndex) => { const station = STATIONS[agent.id] || STATIONS.tin; const work = workFor(agent.id, frame, replay ? undefined : streams[agent.id]); const latest = work.status === 'Working' ? (frame?.milestones ?? []).filter(event => event.agentId === agent.id && event.wave === work.wave).at(-1) : undefined; const thought = latest && ['search', 'batch', 'charts', 'stamp', 'special'].includes(latest.kind) ? ({ search: 'Searching for evidence', batch: 'Writing customer profiles', charts: 'Rendering charts', stamp: 'Checking release criteria', special: 'Handling the custom request' } as Record<string, string>)[latest.kind] : work.status === 'Complete' ? 'Task complete' : work.status === 'Failed' ? 'Waiting for help' : work.status === 'Rework' ? 'Needs another review' : work.status === 'Waiting' && work.wave !== null ? `Next: ${work.label}` : work.label; const selectedAgent = agent.id === selectedId; const statusClass = tone(work.status); const style = { left: `${station.x}%`, top: `${station.y}%`, '--station-accent': station.accent, '--npc-delay': `${-agentIndex * 1.7}s`, '--npc-drift': `${station.x > 50 ? -24 : 24}px`, '--thought-delay': `${-agentIndex * 3}s` } as CSSProperties; return <button key={agent.id} type="button" className={`office-station office-station-${statusClass} ${selectedAgent ? 'is-selected' : ''}`} style={style} onClick={() => setSelectedId(agent.id)} aria-label={`${agent.name}, ${work.status}. ${work.label}`}><span className="office-station-room">{station.room}</span><span className="office-desk"><span className="office-monitor" /><span className="office-desk-top" /><span className="office-desk-leg office-desk-leg-a" /><span className="office-desk-leg office-desk-leg-b" /></span><img src={agent.avatar} alt="" className={`office-agent-sprite pixel-art ${statusClass === 'working' ? 'is-working' : ''}`} /><span className="office-nameplate"><b>{agent.name}</b><span>{station.desk}</span></span><span className="office-status-chip"><i />{work.status}</span>{statusClass !== 'optional' && <span className={`office-thought ${work.status === 'Working' ? 'is-active' : ''}`} title={thought}>{thought}</span>}</button> })}

            <div className="office-watermark">CRUCIBLEFISH / OFFICE FLOOR 01</div>
          </div>
        </main>
        <aside className="office-inspector shrink-0 border-l border-[#222a38] bg-[#10151d]"><div className="office-inspector-tabs"><button type="button" aria-pressed={!roster} className={!roster ? 'is-active' : ''} onClick={() => setRoster(false)}>Activity</button><button type="button" aria-pressed={roster} className={roster ? 'is-active' : ''} onClick={() => setRoster(true)}>Roster</button></div>{!roster ? <div className="office-inspector-scroll"><section className="office-inspector-section office-selected-agent"><div className="flex items-start gap-3"><img src={selected?.avatar} alt={selected?.name || 'Agent'} className="office-inspector-avatar pixel-art" /><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold text-white">{selected?.name}</h2><span className={`office-dot-label office-dot-label-${tone(selectedWork?.status || 'Waiting')}`}>{selectedWork?.status}</span></div><p className="mt-0.5 truncate text-[11px] text-[#8d99ad]">{selected?.role}</p></div></div><div className="office-selected-task"><span className="office-meta-label">CURRENT TASK</span><strong>{selectedWork?.label}</strong><p>{selectedWork?.detail}</p></div><div className="grid grid-cols-2 gap-2"><div className="office-mini-stat"><span>Wave</span><strong>{selectedWork?.wave ?? '—'}</strong></div><div className="office-mini-stat"><span>Artifacts</span><strong>{selectedWork?.artifacts.length ?? 0}</strong></div></div><div className="mt-3 flex gap-2"><button type="button" className="office-action-button" onClick={() => selected && onChat(selected.id)}><Eye className="size-3.5" /> Open chat</button>{selected?.id === 'tin' && <button type="button" className="office-action-button" onClick={onWaves}><Gauge className="size-3.5" /> Wave board</button>}</div></section><section className="office-inspector-section"><div className="office-section-heading"><span>Run signal</span><span>{run ? `${active} active` : 'idle'}</span></div>{run ? <><div className="office-signal-row"><span>Execution</span><strong>{run.mode === 'deterministic_offline' ? 'Local Python' : run.mode === 'byok' ? 'Compatible provider' : 'Gemini'}</strong></div><div className="office-signal-row"><span>Seed</span><strong>{run.seed}</strong></div><div className="office-signal-row"><span>Tokens so far</span><strong>{run.totalTokens.toLocaleString()}</strong></div><div className="office-signal-row"><span>Reports</span><strong>{report.label}</strong></div></> : <p className="office-empty-copy">Open a saved run or approve the brief to see the team move.</p>}</section><section className="office-inspector-section"><div className="office-section-heading"><span>Recent activity</span><button type="button" className="office-link-button" onClick={() => setGuide(value => !value)}><Info className="size-3" /> {guide ? 'Hide guide' : 'How it works'}</button></div>{guide && <p className="office-guide-copy">Read-only observer. No provider calls, agents, prompts or telemetry.</p>}<div className="office-activity-list">{activity.length ? activity.map(event => <button type="button" key={event.id} className="office-activity-item" onClick={() => { if (run && run.status !== 'running') { const position = timeline.events.findIndex(candidate => candidate.id === event.id); if (position >= 0) { setCursor(position); setPaused(true) } } }}><span className="office-activity-marker" style={{ background: WAVE_COLORS[event.wave] || '#94a3b8' }} /><span className="min-w-0 flex-1"><strong>{textFor(event, agents)}</strong><span>{waveLabel(event.wave)} · {new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></span><ChevronRight className="size-3 shrink-0 text-[#67748a]" /></button>) : <p className="office-empty-copy">No run activity yet.</p>}</div></section><section className="office-inspector-section"><div className="office-section-heading"><span>Report trail</span><span>{visibleFiles(run).length + reportFiles(run).length}</span></div><div className="office-file-list">{visibleFiles(run).slice(-7).map(file => <div key={file} className="office-file-item"><FileText className="size-3.5 text-[#8e9aaf]" /><span>{file}</span></div>)}{report.released && reportFiles(run).map(file => <div key={file} className="office-file-item"><FileCheck2 className="size-3.5 text-emerald-300" /><span>{file}</span></div>)}</div>{run && <button type="button" className="office-action-button mt-3 w-full" disabled={!report.released} onClick={() => onResults('summary')}><Download className="size-3.5" /> {report.released ? 'Open reports' : 'Reports not cleared yet'}</button>}</section></div> : <div className="office-inspector-scroll"><section className="office-inspector-section"><div className="office-section-heading"><span>Eleven-agent roster</span><span>{agents.length}</span></div><div className="office-roster-list">{agents.map(agent => { const work = workFor(agent.id, frame, replay ? undefined : streams[agent.id]); return <button type="button" key={agent.id} className={`office-roster-item ${agent.id === selectedId ? 'is-selected' : ''}`} onClick={() => { setSelectedId(agent.id); setRoster(false) }}><img src={agent.avatar} alt="" className="pixel-art size-7" /><span className="min-w-0 flex-1"><b>{agent.name}</b><span>{work.label}</span></span><i className={`office-roster-status office-roster-status-${tone(work.status)}`} aria-label={work.status} /></button> })}</div></section><section className="office-inspector-section"><div className="office-section-heading"><span>Controls</span></div><div className="office-control-help"><Keyboard className="size-4" /><span>Esc closes · Space pauses replay · ← → steps through events</span></div><button type="button" className="office-action-button mt-2 w-full" onClick={() => setPaused(value => !value)}>{paused ? <><CirclePlay className="size-3.5" /> Resume motion</> : <><CirclePause className="size-3.5" /> Pause motion</>}</button></section></div>}</aside>
      </div>
    </div>
  </div>
}