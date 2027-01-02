import type { AgentHandoffLog, AgentWorkStream, CrucibleRunState } from './types'

export function addHandoff(run: CrucibleRunState, entry: AgentHandoffLog) {
  const existing = run.handoffs ?? []
  return existing.some(h => h.id === entry.id) ? run : { ...run, handoffs: [...existing, entry] }
}

// Maya can write alongside Edie without a WaveTask of her own. Multiple batches
// may overlap, so a single end marker does not mean the writer has finished.
export function openBatches(run: CrucibleRunState, id: string) {
  const batches = new Map<number, number>()
  for (const m of run.milestones ?? []) {
    if (m.kind === 'resume' || (m.taskId === 'w3-personas' && m.kind === 'start')) batches.clear()
    if (m.wave !== 3 || m.agentId !== id || !m.count) continue
    if (m.kind === 'batch' && m.total) batches.set(m.count, m.total)
    if (m.kind === 'batchDone') batches.delete(m.count)
  }
  return batches
}

export function workingIds(run: CrucibleRunState, stream?: AgentWorkStream) {
  const working = new Set<string>()
  if (run.status !== 'running') return working
  for (const task of run.tasks) {
    if (task.status === 'running' && (task.agentId !== 'maya' || run.includeMaya)) working.add(task.agentId)
  }
  if (run.includeMaya && run.mode !== 'deterministic_offline' && run.currentWave === 3 && working.has('edie')) {
    const active = run.milestones ? openBatches(run, 'maya').size > 0
      : stream?.active && stream.agentId === 'maya' && stream.runId === run.runId && stream.wave === 3
    if (active) working.add('maya')
  }
  if (run.currentWave === 5 && run.milestones?.filter(m => ['special', 'specialDone', 'resume'].includes(m.kind)).at(-1)?.kind === 'special') {
    working.add('edie')
  }
  return working
}

export function officeStatus(run: CrucibleRunState | null, approval: boolean, maya?: AgentWorkStream) {
  if (run?.status === 'running') {
    const n = workingIds(run, maya).size
    return n ? `${n} active` : `Wave ${run.currentWave}`
  }
  if (approval) return 'Review needed'
  if (run?.status === 'cancelled') return 'Stopped'
  if (run?.qaVerdict === 'REWORK REQUIRED') return 'Rework'
  if (run?.status === 'failed') return 'Failed'
  if (run?.status === 'completed') return 'Complete'
  return ''
}