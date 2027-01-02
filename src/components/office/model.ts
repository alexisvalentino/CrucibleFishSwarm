import type { AgentWorkStream, CrucibleRunState, OfficeMilestone, WaveTask } from '../../types'

export type OfficeEventKind =
  | 'start' | 'done' | 'failed' | 'stop' | 'resume' | 'halt' | 'finish'
  | 'search' | 'local' | 'web' | 'unverified' | 'fallback'
  | 'batch' | 'batchDone' | 'profiles' | 'special' | 'specialDone' | 'charts' | 'stamp'
  | 'handoff'

export interface OfficeEvent {
  id: string
  at: string
  kind: OfficeEventKind
  agentId: string
  wave: number
  taskId?: string
  handoffId?: string
  count?: number
  total?: number
  artifacts?: string[]
  offset: number
}

export interface OfficeFrame extends CrucibleRunState {
  milestones: OfficeMilestone[]
}

export interface OfficeWork {
  status: 'Working' | 'Complete' | 'Failed' | 'Waiting' | 'Not assigned' | 'Rework'
  wave: number | null
  label: string
  detail: string
  artifacts: string[]
}

const WAVE_LABELS: Record<number, string> = {
  0: 'Brief locked',
  1: 'Research & surface',
  2: 'Calibration',
  3: 'Customer stories',
  4: 'Simulation & audit',
  5: 'Publishing',
  6: 'QA release gate',
}

const VISIBLE_ARTIFACT = /^(?:brief\.json|research\.json|surface_map\.json|blueprint\.json|personas\.json|threads\.json|sim_results\.json|data_audit\.json|verified_tables\.md|critique\.md|pilot_plan\.md|PDF_LAYOUT_SPEC\.md|report_copy\.json|action_plan\.json|gtm_play\.md|qa_report\.json|charts\/[A-Za-z0-9_.-]+\.png)$/

const TASK_ARTIFACTS: Record<string, string[]> = {
  'w0-brief': ['brief.json'],
  'w1-research': ['research.json', 'live_analogs.json'],
  'w1-surface': ['surface_map.json'],
  'w2-blueprint': ['blueprint.json'],
  'w3-personas': ['personas.json', 'threads.json'],
  'w4-simulate': ['sim_results.json', 'facts.json'],
  'w4-audit': ['data_audit.json', 'verified_tables.md'],
  'w5-critique': ['critique.md'],
  'w5-pilot': ['action_plan.json', 'pilot_plan.md'],
  'w5-design': ['PDF_LAYOUT_SPEC.md'],
  'w5-copy': ['report_copy.json'],
  'w5-gtm': ['gtm_play.md'],
  'w5-render': ['charts/fan.png', 'charts/states_area.png', 'charts/segment_bars.png'],
  'w6-qa': ['qa_report.json'],
}

function timestamp(value: string | undefined): number {
  const parsed = value ? Date.parse(value) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}

function sortEvents(events: OfficeEvent[]): OfficeEvent[] {
  const seen = new Set<string>()
  const sorted = events
    // Keep source insertion order for same-timestamp milestones. The event ID
    // contains an index, but lexicographic sorting would put 11 before 3.
    .sort((a, b) => timestamp(a.at) - timestamp(b.at))
    .filter(event => {
      if (seen.has(event.id)) return false
      seen.add(event.id)
      return true
    })
  const first = timestamp(sorted[0]?.at)
  return sorted.map((event, index) => ({ ...event, offset: Math.max(0, timestamp(event.at) - first) + index }))
}

function taskEvents(run: CrucibleRunState): OfficeEvent[] {
  const events: OfficeEvent[] = []
  for (const task of run.tasks) {
    if (task.startedAt) events.push({ id: `task-start-${task.id}`, at: task.startedAt, kind: 'start', agentId: task.agentId, wave: task.wave, taskId: task.id, artifacts: task.artifacts, offset: 0 })
    if (task.status === 'done' && task.finishedAt) events.push({ id: `task-done-${task.id}`, at: task.finishedAt, kind: 'done', agentId: task.agentId, wave: task.wave, taskId: task.id, artifacts: task.artifacts, offset: 0 })
    if (task.status === 'failed' && task.finishedAt) events.push({ id: `task-failed-${task.id}`, at: task.finishedAt, kind: 'failed', agentId: task.agentId, wave: task.wave, taskId: task.id, offset: 0 })
  }
  return events
}

function handoffEvents(run: CrucibleRunState): OfficeEvent[] {
  return (run.handoffs ?? []).map(handoff => ({
    id: `handoff-${handoff.id}`,
    at: handoff.timestamp,
    kind: 'handoff' as const,
    agentId: handoff.fromAgentId,
    wave: handoff.wave,
    handoffId: handoff.id,
    artifacts: handoff.artifacts,
    offset: 0,
  }))
}

function artifactsForTask(taskId: string | undefined, source: CrucibleRunState, fallback: string[] = []) {
  const candidates = TASK_ARTIFACTS[taskId || ''] || fallback
  const present = new Set(source.artifacts.map(artifact => artifact.path))
  return candidates.filter(path => present.has(path))
}

function milestoneEvents(run: CrucibleRunState): OfficeEvent[] {
  return (run.milestones ?? []).map((milestone, index) => ({
    id: `milestone-${index}-${milestone.kind}-${milestone.agentId}`,
    at: milestone.at,
    kind: milestone.kind,
    agentId: milestone.agentId,
    wave: milestone.wave,
    taskId: milestone.taskId,
    count: milestone.count,
    total: milestone.total,
    offset: 0,
  }))
}

export function buildTimeline(run: CrucibleRunState): { events: OfficeEvent[]; reconstructed: boolean } {
  const milestones = milestoneEvents(run)
  const reconstructed = milestones.length === 0
  const events = sortEvents([
    ...milestones,
    ...(reconstructed ? taskEvents(run) : []),
    ...handoffEvents(run),
  ])
  if (!events.some(event => event.kind === 'finish' || event.kind === 'halt' || event.kind === 'stop') && run.status !== 'running' && run.status !== 'created') {
    events.push({ id: 'office-finish', at: run.updatedAt, kind: run.status === 'completed' ? 'finish' : run.status === 'cancelled' ? 'stop' : 'halt', agentId: 'tin', wave: run.currentWave, offset: events.length })
  }
  return { events: sortEvents(events), reconstructed }
}

function emptyFrame(run: CrucibleRunState): OfficeFrame {
  return {
    ...run,
    status: 'created',
    currentWave: 0,
    verdict: undefined,
    qaVerdict: undefined,
    finalSummary: undefined,
    handoffs: [],
    milestones: [],
    tasks: run.tasks.map(task => ({ ...task, artifacts: [...task.artifacts], status: 'pending', startedAt: undefined, finishedAt: undefined, error: undefined })),
    artifacts: run.artifacts.filter(artifact => artifact.path === 'brief.json').map(artifact => ({ ...artifact })),
  }
}

function applyEvent(frame: OfficeFrame, event: OfficeEvent, source: CrucibleRunState) {
  frame.currentWave = Math.max(frame.currentWave, event.wave)
  frame.updatedAt = event.at
  frame.milestones.push({ at: event.at, agentId: event.agentId, wave: event.wave, kind: event.kind as OfficeMilestone['kind'], taskId: event.taskId, count: event.count, total: event.total })
  const task = event.taskId ? frame.tasks.find(item => item.id === event.taskId) : undefined
  if (task && event.kind === 'start') {
    task.status = 'running'
    task.startedAt = event.at
    frame.status = 'running'
  } else if (task && event.kind === 'done') {
    task.status = 'done'
    task.finishedAt = event.at
  } else if (task && event.kind === 'failed') {
    task.status = 'failed'
    task.finishedAt = event.at
  }
  if (task && ['start', 'done', 'failed'].includes(event.kind)) {
    if (event.kind !== 'start') {
      const mapped = artifactsForTask(event.taskId, source, event.artifacts || [])
      if (mapped.length) task.artifacts = mapped
    }
  }
  if (event.kind === 'start' && event.wave > 0) frame.status = 'running'
  if (event.kind === 'handoff' && event.handoffId) {
    const handoff = source.handoffs?.find(item => item.id === event.handoffId)
    if (handoff && !(frame.handoffs ?? []).some(item => item.id === handoff.id)) frame.handoffs = [...(frame.handoffs ?? []), { ...handoff }]
  }
  if (event.kind === 'stop') frame.status = 'cancelled'
  if (event.kind === 'halt') {
    frame.status = 'failed'
    frame.qaVerdict = source.qaVerdict
  }
  if (event.kind === 'finish') {
    frame.status = source.status === 'completed' ? 'completed' : 'failed'
    frame.qaVerdict = source.qaVerdict
    frame.verdict = source.verdict
    frame.finalSummary = source.finalSummary
    frame.artifacts = source.artifacts.map(artifact => ({ ...artifact }))
  }
  if (event.kind === 'resume') frame.status = 'running'
  if (event.kind === 'done' && event.artifacts) {
    const existing = new Set(frame.artifacts.map(item => item.path))
    for (const path of artifactsForTask(event.taskId, source, event.artifacts)) {
      const artifact = source.artifacts.find(item => item.path === path)
      if (artifact && !existing.has(path)) frame.artifacts.push({ ...artifact })
    }
  }
  if (event.kind === 'done' && event.taskId) {
    const existing = new Set(frame.artifacts.map(item => item.path))
    for (const path of artifactsForTask(event.taskId, source)) {
      const artifact = source.artifacts.find(item => item.path === path)
      if (artifact && !existing.has(path)) frame.artifacts.push({ ...artifact })
    }
  }
}

export function frameAt(run: CrucibleRunState, events: OfficeEvent[], index: number): OfficeFrame {
  const frame = emptyFrame(run)
  for (const event of events.slice(0, Math.max(0, index + 1))) applyEvent(frame, event, run)
  return frame
}

function taskFor(agentId: string, run: CrucibleRunState): WaveTask | undefined {
  const rank = (status: WaveTask['status']) => status === 'running' ? 5 : status === 'failed' ? 4 : status === 'pending' ? 1 : 3
  return run.tasks.filter(task => task.agentId === agentId).sort((a, b) => rank(b.status) - rank(a.status) || b.wave - a.wave || timestamp(b.startedAt || b.finishedAt) - timestamp(a.startedAt || a.finishedAt))[0]
}

export function workFor(agentId: string, run: CrucibleRunState | null, stream?: AgentWorkStream): OfficeWork {
  if (!run) return { status: 'Waiting', wave: null, label: 'Awaiting a brief', detail: 'Tin has not launched a Crucible run.', artifacts: [] }
  if (agentId === 'maya' && !run.includeMaya) return { status: 'Not assigned', wave: null, label: 'Optional specialist', detail: 'Maya is off for this run.', artifacts: [] }
  const task = taskFor(agentId, run)
  const batches = (run.milestones ?? []).filter(item => item.agentId === agentId && item.kind === 'batch')
  const completedBatches = new Set((run.milestones ?? []).filter(item => item.agentId === agentId && item.kind === 'batchDone').map(item => item.count))
  const activeMayaBatches = (() => {
    if (agentId !== 'maya' || run.status !== 'running') return false
    let open = new Map<number, number>()
    for (const milestone of run.milestones ?? []) {
      if (milestone.kind === 'resume' || (milestone.taskId === 'w3-personas' && milestone.kind === 'start')) open = new Map()
      if (milestone.agentId !== 'maya' || milestone.wave !== 3 || !milestone.count) continue
      if (milestone.kind === 'batch' && milestone.total) open.set(milestone.count, milestone.total)
      if (milestone.kind === 'batchDone') open.delete(milestone.count)
    }
    return open.size > 0
  })()
  const live = stream?.runId === run.runId && stream.agentId === agentId && stream.active && run.status === 'running'
    && (agentId !== 'maya' || activeMayaBatches || (run.milestones ?? []).length === 0)
  if (live || activeMayaBatches) {
    const wave = stream?.wave ?? 3
    return { status: 'Working', wave, label: agentId === 'maya' ? 'Writing a parallel batch' : `Working in ${waveLabel(wave)}`, detail: 'The run checkpoint reports this specialist as active.', artifacts: task?.artifacts ?? [] }
  }
  if (agentId === 'tess' && run.qaVerdict === 'REWORK REQUIRED') {
    return { status: 'Rework', wave: task?.wave ?? run.currentWave, label: task?.label ?? 'QA rework required', detail: 'The release gate did not clear this run.', artifacts: task?.artifacts ?? [] }
  }
  const deliveredArtifacts = task ? artifactsForTask(task.id, run, task.artifacts) : []
  if (task?.status === 'failed') {
    return { status: run.qaVerdict === 'REWORK REQUIRED' && agentId === 'tess' ? 'Rework' : 'Failed', wave: task?.wave ?? run.currentWave, label: task?.label ?? 'Work halted', detail: 'The run needs attention before it can continue.', artifacts: deliveredArtifacts }
  }
  if (task?.status === 'running' && run.status === 'running') return { status: 'Working', wave: task.wave, label: task.label, detail: WAVE_LABELS[task.wave] || 'Working', artifacts: [] }
  if (task?.status === 'done') {
    const provenance = (run.milestones ?? []).filter(item => item.agentId === agentId && ['local', 'web', 'unverified', 'fallback'].includes(item.kind)).at(-1)
    const detail = provenance?.kind === 'local' ? 'Research used local references.' : provenance?.kind === 'web' ? 'Research used provider-grounded web evidence.' : provenance?.kind === 'unverified' ? 'Evidence was retained with an unverified label.' : provenance?.kind === 'fallback' ? 'A validated fallback artifact was used.' : 'Deliverable recorded in the run checkpoint.'
    return { status: 'Complete', wave: task.wave, label: task.label, detail, artifacts: deliveredArtifacts }
  }
  return { status: 'Waiting', wave: task?.wave ?? null, label: task?.label ?? 'On standby', detail: task ? WAVE_LABELS[task.wave] || 'Queued' : 'No task assigned in this run.', artifacts: [] }
}

export function visibleFiles(run: CrucibleRunState | null) {
  return (run?.artifacts ?? []).map(item => item.path).filter(path => VISIBLE_ARTIFACT.test(path))
}

export function reportFiles(run: CrucibleRunState | null) {
  if (!run) return []
  const present = new Set(run.artifacts.map(artifact => artifact.path))
  return [run.briefPdfFilename, run.pdfFilename].filter((file): file is string => Boolean(file && present.has(file)))
}

export function reportState(run: CrucibleRunState | null) {
  if (!run) return { released: false, label: 'No report yet' }
  const hasFull = Boolean(run.pdfFilename && run.artifacts.some(item => item.path === run.pdfFilename))
  const hasBrief = Boolean(run.briefPdfFilename && run.artifacts.some(item => item.path === run.briefPdfFilename))
  const cleared = run.qaVerdict === 'PASS (SHIP)' || run.qaVerdict === 'PASS WITH CAVEATS'
  const released = run.status === 'completed' && cleared && hasFull && hasBrief
  return { released, label: released ? 'QA-cleared reports ready' : run.qaVerdict === 'REWORK REQUIRED' ? 'Draft reports · rework required' : 'Reports are still being prepared' }
}

export function waveLabel(wave: number) { return WAVE_LABELS[wave] || `Wave ${wave}` }