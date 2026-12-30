// What the window should be showing. The agent sets it through tools; the UI polls /api/ui. A monotonically
// increasing `rev` lets the UI see that something changed without diffing the payload.
import type { ChartSpec } from '../charts/spec'

export interface UiSnapshot {
  rev: number
  runId: string | null
  /** The chart the agent last asked to show, if any. */
  chart: ChartSpec | null
  chartRev: number
  /** What the window should show: a run, or the conversation (used while the agent is still asking questions). */
  view: 'run' | 'chat'
}

export class UiState {
  private s: UiSnapshot = { rev: 0, runId: null, chart: null, chartRev: 0, view: 'run' }

  show(runId: string, chart?: unknown) {
    this.s = {
      rev: this.s.rev + 1,
      runId,
      chart: chart ? (chart as ChartSpec) : this.s.runId === runId ? this.s.chart : null,
      chartRev: chart ? this.s.chartRev + 1 : this.s.chartRev,
      view: 'run',
    }
  }

  /** Bring the conversation to the front. */
  chat() {
    this.s = { ...this.s, rev: this.s.rev + 1, view: 'chat' }
  }

  endIntake() {
    if (this.s.view === 'chat') this.s = { ...this.s, rev: this.s.rev + 1, view: 'run', runId: null, chart: null }
  }

  get(): UiSnapshot {
    return this.s
  }
}
