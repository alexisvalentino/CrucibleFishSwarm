import assert from 'node:assert/strict'
import { it } from 'node:test'
import type { AgentHandoffLog, AgentWorkStream, CrucibleRunState, WaveTask } from '../src/types.js'
import { buildTimeline, frameAt, workFor, visibleFiles, reportState } from '../src/components/office/model.js'
import { addHandoff, officeStatus } from '../src/officeStatus.js'

const time = (sec: number) => new Date(1_800_000_000_000 + sec * 1000).toISOString()
function task(id: string, agentId: string, wave: number, status: WaveTask['status']): WaveTask {
  return {
    id,
    agentId,
    agentName: agentId,
    wave,
    status,
    label: id,
    artifacts: [],
    ...(status === 'running' ? { startedAt: time(wave) } : {}),
    ...(status === 'done' || status === 'failed' ? { finishedAt: time(wave + 1) } : {}),
  }
}
const file = (path: string) => ({ path, size: 7000, type: 'file' })
function run(): CrucibleRunState {
  return {
    runId: 'one', title: 'Test', createdAt: time(0), updatedAt: time(12), currentWave: 1,
    status: 'running', mode: 'byok', includeMaya: false, ephemeral: true, seed: 17, totalTokens: 72,
    tasks: [task('w0-brief', 'tin', 0, 'done'), task('w1-research', 'quinn', 1, 'running'), task('w1-surface', 'milo', 1, 'running')],
    logs: [], handoffs: [], artifacts: [file('brief.json'), file('_run_state.json'), file('exec_log.json')],
  }
}

it('counts actual parallel specialists; ignores stale streams, optional standby and closed work', () => {
  const r = run()
  const stale: AgentWorkStream = { runId: 'other', agentId: 'maya', wave: 3, active: true, stepLabel: 'unsafe', streamText: 'secret', steps: [], updatedAt: time(4) }
  assert.equal(officeStatus(r, false), '2 active')
  assert.equal(officeStatus(null, true), 'Review needed')
  assert.equal(workFor('maya', r, stale).status, 'Not assigned')
  r.currentWave = 3
  r.includeMaya = true
  r.tasks = [task('w3-personas', 'edie', 3, 'running')]
  assert.notEqual(workFor('maya', r, stale).status, 'Working')
  const active = { ...stale, runId: r.runId }
  assert.equal(workFor('maya', r, active).status, 'Working')
  assert.doesNotMatch(JSON.stringify(workFor('maya', r, active)), /unsafe|secret/)
  r.status = 'cancelled'
  assert.equal(officeStatus(r, false), 'Stopped')
  assert.notEqual(workFor('maya', r, active).status, 'Working')
})

it('merges handoffs once, including the final snapshot; reconstructs without leaking future work or changing the run', () => {
  const r = run()
  const pass = { id: 'a', wave: 1, timestamp: time(2), fromAgentId: 'tin', toAgentId: 'quinn', summary: 'private brief text' } as AgentHandoffLog
  const updated = addHandoff(r, pass)
  assert.equal(addHandoff(updated, pass), updated)
  assert.equal(r.handoffs?.length, 0)
  updated.handoffs!.push({ ...pass, id: 'b', timestamp: time(10), wave: 6, fromAgentId: 'tess', toAgentId: 'tin' })
  updated.tasks[1] = { ...updated.tasks[1], status: 'done', finishedAt: time(5) }
  updated.tasks[2] = { ...updated.tasks[2], status: 'done', finishedAt: time(4) }
  updated.status = 'completed'
  updated.currentWave = 6
  updated.qaVerdict = 'PASS (SHIP)'
  updated.artifacts.push(file('research.json'), file('sim_results.json'))
  const before = JSON.stringify(updated)
  const timeline = buildTimeline(updated)
  assert.equal(timeline.reconstructed, true)
  assert.equal(timeline.events.filter(e => e.kind === 'handoff').length, 2)
  assert.doesNotMatch(JSON.stringify(timeline.events), /private brief/)
  const step = timeline.events.findIndex(e => e.handoffId === 'a')
  const view = frameAt(updated, timeline.events, step)
  assert.equal(view.status, 'running')
  assert.equal(view.currentWave, 1)
  assert.equal(view.tasks.filter(t => t.status === 'running').length, 2)
  assert.equal(view.qaVerdict, undefined)
  assert.equal(view.handoffs?.length, 1)
  assert.deepEqual(visibleFiles(view), ['brief.json'])
  assert.equal(frameAt(updated, timeline.events, timeline.events.length - 1).status, 'completed')
  assert.equal(JSON.stringify(updated), before)
})

it('plays distinct retry attempts and uses recorded search/profiles and batch activity without raw model output', () => {
  const r = run()
  r.tasks.push(task('w3-personas', 'edie', 3, 'done'))
  r.includeMaya = true
  r.status = 'completed'
  r.milestones = [
    { at: time(1), kind: 'start', agentId: 'quinn', wave: 1, taskId: 'w1-research' },
    { at: time(2), kind: 'failed', agentId: 'quinn', wave: 1, taskId: 'w1-research' },
    { at: time(3), kind: 'resume', agentId: 'tin', wave: 1 },
    { at: time(4), kind: 'start', agentId: 'quinn', wave: 1, taskId: 'w1-research' },
    { at: time(5), kind: 'local', agentId: 'quinn', wave: 1 },
    { at: time(5), kind: 'done', agentId: 'quinn', wave: 1, taskId: 'w1-research' },
    { at: time(6), kind: 'start', agentId: 'edie', wave: 3, taskId: 'w3-personas' },
    { at: time(6), kind: 'batch', agentId: 'maya', wave: 3, count: 2, total: 2 },
    { at: time(7), kind: 'batchDone', agentId: 'maya', wave: 3, count: 2, total: 2 },
    { at: time(8), kind: 'profiles', agentId: 'edie', wave: 3, count: 20 },
  ]
  const { events, reconstructed } = buildTimeline(r)
  assert.equal(reconstructed, false)
  const at = (kind: string) => frameAt(r, events, events.findIndex(e => e.kind === kind))
  assert.equal(workFor('quinn', at('failed')).status, 'Failed')
  assert.equal(workFor('quinn', at('local')).status, 'Working')
  assert.equal(workFor('maya', at('batch')).status, 'Working')
  assert.notEqual(workFor('maya', at('batchDone')).status, 'Working')
  assert.match(workFor('quinn', at('batch')).detail, /local/i)
  assert.ok(events.every((item, i) => i === 0 || item.offset > events[i - 1].offset), 'Separate same-tick milestones in visual playback')
})

it('never releases a provisional, missing or failed report pair or exposes internal files', () => {
  const r = run()
  r.currentWave = 6
  r.tasks = [task('w5-render', 'ada', 5, 'done'), task('w6-qa', 'tess', 6, 'done')]
  r.qaVerdict = 'PASS WITH CAVEATS'
  r.pdfFilename = 'Shop_Full_Simulation_Report.pdf'
  r.briefPdfFilename = 'Shop_Brief_Report.pdf'
  r.artifacts.push(file(r.pdfFilename), file('charts/fan.png'), file('charts/../secret.png'))
  assert.equal(reportState(r).released, false)
  r.status = 'completed'
  assert.equal(reportState(r).released, false)
  r.artifacts.push(file(r.briefPdfFilename))
  assert.equal(reportState(r).released, true)
  assert.deepEqual(visibleFiles(r).sort(), ['brief.json', 'charts/fan.png'], 'Only the QA-aware report controls may offer PDFs')
  r.status = 'failed'
  r.qaVerdict = 'REWORK REQUIRED'
  assert.equal(officeStatus(r, false), 'Rework')
  assert.equal(reportState(r).released, false)
  assert.equal(workFor('tess', r).status, 'Rework')
})

it('keeps recorded transfers and stable same-tick order, does not leak later outputs or mutate task artifacts', () => {
  const r = run()
  r.status = 'completed'
  r.tasks.push(task('w3-personas', 'edie', 3, 'done'), task('w5-copy', 'edie', 5, 'done'))
  r.handoffs = [{ id: 't1', wave: 3, fromAgentId: 'milo', toAgentId: 'edie', timestamp: time(2), summary: 'hidden' } as AgentHandoffLog]
  r.milestones = [
    { kind: 'done', at: time(0), taskId: 'w0-brief', agentId: 'tin', wave: 0 },
    { kind: 'start', at: time(1), taskId: 'w3-personas', agentId: 'edie', wave: 3 },
    { kind: 'profiles', at: time(3), count: 16, agentId: 'edie', wave: 3 },
    { kind: 'done', at: time(3), taskId: 'w3-personas', agentId: 'edie', wave: 3 },
    { kind: 'finish', at: time(10), agentId: 'tin', wave: 6 },
  ]
  const before = JSON.stringify(r)
  const { events } = buildTimeline(r)
  assert.deepEqual(events.map(e => e.kind), ['done', 'start', 'handoff', 'profiles', 'done', 'finish'])
  const frame = frameAt(r, events, 3)
  assert.equal(workFor('edie', frame).status, 'Working')
  assert.equal(frame.handoffs?.length, 1)
  assert.equal(JSON.stringify(r), before)
  assert.equal(workFor('edie', frameAt(r, events, 4)).status, 'Complete')
})

it('does not mark the whole run or a final render failure as a successful delivery', () => {
  const r = run()
  r.status = 'failed'
  r.qaVerdict = 'REWORK REQUIRED'
  r.tasks = [{ ...task('w6-qa', 'tess', 6, 'failed'), error: 'sensitive diagnostics' }]
  assert.doesNotMatch(JSON.stringify(workFor('tess', r)), /sensitive/)
  assert.equal(reportState(r).released, false)
  r.status = 'cancelled'
  r.qaVerdict = undefined
  const { events } = buildTimeline(r)
  assert.equal(events.at(-1)?.kind, 'stop')
  assert.equal(frameAt(r, events, events.length - 1).status, 'cancelled')
})

it('keeps one finish event after interruptions and filters the next wave from a mid-run seek', () => {
  const r = run()
  r.status = 'completed'
  r.currentWave = 6
  r.qaVerdict = 'PASS (SHIP)'
  r.milestones = [
    { kind: 'done', at: time(0), agentId: 'tin', wave: 0, taskId: 'w0-brief' },
    { kind: 'stop', at: time(1), agentId: 'tin', wave: 1 },
    { kind: 'resume', at: time(2), agentId: 'tin', wave: 1 },
    { kind: 'done', at: time(3), agentId: 'quinn', wave: 1, taskId: 'w1-research' },
    { kind: 'finish', at: time(4), agentId: 'tin', wave: 6 },
  ]
  r.artifacts.push(file('research.json'), file('sim_results.json'))
  const { events } = buildTimeline(r)
  assert.equal(frameAt(r, events, 1).status, 'cancelled')
  assert.deepEqual(visibleFiles(frameAt(r, events, 3)), ['brief.json', 'research.json'])
  assert.equal(frameAt(r, events, 3).qaVerdict, undefined)
  assert.equal(frameAt(r, events, 4).qaVerdict, 'PASS (SHIP)')
  assert.deepEqual(r.tasks[1].artifacts, [])
})

it('shows no work for a cancelled batch or an unrelated failure, and no draft output on task start', () => {
  const r = run()
  r.includeMaya = true
  r.currentWave = 3
  r.tasks = [task('w3-personas', 'edie', 3, 'running'), task('w6-qa', 'tess', 6, 'pending')]
  r.artifacts.push(file('personas.json'))
  r.milestones = [
    { kind: 'start', at: time(2), agentId: 'edie', wave: 3, taskId: 'w3-personas' },
    { kind: 'batch', at: time(2), agentId: 'maya', wave: 3, count: 2, total: 4 },
  ]
  r.status = 'cancelled'
  assert.notEqual(workFor('maya', r).status, 'Working')
  r.status = 'failed'
  assert.notEqual(workFor('tess', r).status, 'Failed')
  assert.deepEqual(workFor('edie', frameAt(r, buildTimeline(r).events, 0)).artifacts, [])
})

it('does not treat real task declarations as delivered files or pre-assigned Maya as a working writer', () => {
  const r = run()
  r.currentWave = 3
  r.tasks = [{ ...task('w3-personas', 'edie', 3, 'running'), artifacts: ['personas.json', 'threads.json'] }]
  r.includeMaya = true
  r.milestones = [{ at: time(2), kind: 'start', wave: 3, agentId: 'edie', taskId: 'w3-personas' }]
  assert.deepEqual(workFor('edie', r).artifacts, [])
  assert.notEqual(workFor('maya', r, { active: true, agentId: 'maya', wave: 3, runId: 'one' } as AgentWorkStream).status, 'Working')
  r.milestones.push({ at: time(3), kind: 'batch', agentId: 'maya', wave: 3, count: 2, total: 4 })
  assert.equal(workFor('maya', r).status, 'Working')
  r.milestones.push({ at: time(4), kind: 'resume', agentId: 'tin', wave: 3 })
  assert.notEqual(workFor('maya', r).status, 'Working')
})

it('keeps insertion order past ten milestones and restores a failed checkpoint at the last frame only', () => {
  const r = run()
  r.status = 'failed'
  r.currentWave = 6
  r.qaVerdict = 'REWORK REQUIRED'
  r.tasks = [task('w6-qa', 'tess', 6, 'failed')]
  r.milestones = Array.from({ length: 11 }, (_, count) => ({ kind: 'batch', at: time(2), agentId: 'edie', wave: 3, count: count + 1, total: 11 }))
  r.milestones.push({ kind: 'halt', at: time(6), agentId: 'tin', wave: 6 })
  const { events } = buildTimeline(r)
  assert.deepEqual(events.slice(0, 11).map(e => e.count), Array.from({ length: 11 }, (_, i) => i + 1))
  assert.equal(frameAt(r, events, 10).qaVerdict, undefined)
  assert.equal(frameAt(r, events, 11).qaVerdict, 'REWORK REQUIRED')
})