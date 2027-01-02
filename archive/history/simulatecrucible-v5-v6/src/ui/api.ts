// Thin client for the local server. In Electron the preload supplies the port and token; in a browser dev
// session they come from the query string (?api=...&token=...), which is only for development.
import type { RunRecord, RunSummary } from '../core/types'
import type { ChartResult } from '../charts/spec'
import type { Validation } from '../quant/validation'
import type { AdaptiveStudy, compareStudies, studyReport } from '../core/adaptive-study'
import type { SyntheticComparison, SyntheticComparisonInput } from '../core/synthetic-comparison'

export interface StudyView { study: AdaptiveStudy; report: ReturnType<typeof studyReport>; comparison: null | { parentId: string; metrics: ReturnType<typeof compareStudies> } }
export interface Completion { ready: boolean; missing: string[]; explicitlyUnavailable: string[]; reportSummaryAvailable: boolean; note: string; specialRequest: { request: string; resolution: { status: 'fulfilled' | 'partial' | 'unsupported'; note: string; updatedAt: string } | null } | null }

interface Conn { apiUrl: string; token: string; mcpUrl: string }
let conn: Promise<Conn> | null = null

declare global { interface Window { simulatecrucible?: { connection(): Promise<Conn>; saveSummaryPdf(title: string): Promise<boolean> } } }

function connection(): Promise<Conn> {
  conn ??= (async () => {
    if (window.simulatecrucible) return window.simulatecrucible.connection()
    const q = new URLSearchParams(location.search)
    const apiUrl = q.get('api')
    const token = q.get('token')
    if (!apiUrl || !token) throw new Error('Not connected: open this in the Crucible Fish app, or add ?api=...&token=... for development.')
    return { apiUrl, token, mcpUrl: apiUrl.replace(/\/api$/, '/mcp') }
  })()
  return conn
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const c = await connection()
  const res = await fetch(`${c.apiUrl}${path}`, { ...init, headers: { Authorization: `Bearer ${c.token}`, 'content-type': 'application/json', ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`)
  return body as T
}

export interface UiSnapshot { rev: number; runId: string | null; chart: { type: string; title?: string; options?: Record<string, unknown> } | null; chartRev: number; view: 'run' | 'chat' }
export interface ChatMessage { n: number; at: string; session: number; role: 'user' | 'agent'; text: string }
export interface ChatLog { session?: number; runId?: string; messages: ChatMessage[] }
export interface ChartInfo { type: string; title: string; group: string; badge: string; question: string; ready: boolean; reason?: string }
export interface Customers { telemetry: { customerCount: number; day1Adoption: number; day14Active: number; day30Active: number } | null; archetypes: Array<{ archetype: string; n: number; day1: number; day14: number; day30: number }>; reasons: Array<{ reason: string; count: number }>; compare: { personaDay30: number; rulesDay30: number; gapPoints: number; note: string } | null }
export interface TractionProfile { id: number; location: string; attributes: Record<string, string | number | boolean>; discoveryChannels: string[]; journeyLogged: boolean }
export interface TractionPage { approved: boolean; population: { locations: Array<{ label: string; count: number }>; profileFields: string[]; averages: Record<string, number | null>; categorical: Record<string, Array<{ label: string; count: number }>> }; results: null | { exposed: number; opened: number; asked: number; ignored: number; left: number; understood: number; topics: Array<{ label: string; count: number }>; routes: Array<{ label: string; count: number }>; channels: Array<{ label: string; count: number }>; byLocation: Array<{ label: string; exposed: number; asked: number }> }; profiles: TractionProfile[] }

export const api = {
  connection,
  ui: () => req<UiSnapshot>('/ui'),
  intake: (after = 0) => req<ChatLog>(`/conversation?after=${after}`),
  discardIntake: (session: number, lastNumber: number) => req<{ removed: number }>('/conversation/discard', { method: 'POST', body: JSON.stringify({ session, lastNumber }) }),
  conversation: (id: string, after = 0) => req<ChatLog>(`/runs/${id}/conversation?after=${after}`),
  runs: () => req<RunSummary[]>('/runs?history=all'),
  updateHistory: (id: string, patch: Partial<Pick<RunSummary, 'title' | 'favorite' | 'inArchive'>>) =>
    req<{ saved: boolean }>(`/runs/${id}/history`, { method: 'POST', body: JSON.stringify(patch) }),
  duplicate: (id: string) => req<{ runId: string }>(`/runs/${id}/duplicate`, { method: 'POST' }),
  run: (id: string) => req<RunRecord>(`/runs/${id}`),
  completion: (id: string) => req<Completion>(`/runs/${id}/completion`),
  remove: (id: string) => req<{ deleted: boolean }>(`/runs/${id}/delete`, { method: 'POST' }),
  charts: (id: string) => req<ChartInfo[]>(`/runs/${id}/charts`),
  chart: (id: string, spec: unknown) => req<ChartResult>(`/runs/${id}/chart`, { method: 'POST', body: JSON.stringify(spec) }),
  customers: (id: string, written = false) => req<Customers>(`/runs/${id}/customers${written ? '?source=written' : ''}`),
  comparisonTemplate: (id: string) => req<SyntheticComparisonInput>(`/runs/${id}/synthetic-comparisons/template`),
  compareSynthetic: (id: string, input: SyntheticComparisonInput) => req<SyntheticComparison>(`/runs/${id}/synthetic-comparisons`, { method: 'POST', body: JSON.stringify(input) }),
  study: (id: string) => req<StudyView | null>(`/runs/${id}/study`),
  studyPrepare: (id: string, seed: number, plan: unknown) => req<unknown>(`/runs/${id}/study`, { method: 'POST', body: JSON.stringify({ seed, plan }) }),
  studyAskJojo: (id: string) => req<StudyView>(`/runs/${id}/study/ask-jojo`, { method: 'POST' }),
  studyFork: (id: string) => req<{ runId: string }>(`/runs/${id}/study/fork`, { method: 'POST' }),
  studyApproveRun: (id: string) => req<StudyView>(`/runs/${id}/study/approve-run`, { method: 'POST' }),
  studyRepeat: (id: string) => req<StudyView>(`/runs/${id}/study/repeat`, { method: 'POST' }),
  traction: (seed: number, after = 0) => req<TractionPage>(`/traction/${seed}?after=${after}`),
  createTraction: (size: number, seed: number) => req<unknown>('/traction', { method: 'POST', body: JSON.stringify({ size, seed }) }),
  approveTraction: (seed: number) => req<unknown>(`/traction/${seed}/approve`, { method: 'POST' }),
  validation: () => req<Validation>('/validation'),
}
