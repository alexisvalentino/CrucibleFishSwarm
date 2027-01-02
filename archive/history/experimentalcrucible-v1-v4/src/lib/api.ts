import type { MarketInputs } from '@/engine/market'
import type { Brief, DepthTier, MarketEvidence, SegmentAdjust } from '@/engine/types'

export interface ApiStatus {
  ai: boolean
  firecrawl: boolean
  tokenRequired: boolean
  aiCallCap: number
  guideCap?: number
}

export interface GuideAnswer {
  answer: string
  inScope: boolean
  /** Run data the answer relies on, checked by the server against the run summary. */
  refs?: Array<{ kind: 'day' | 'segment' | 'driver' | 'profile'; value: string }>
  /** Numbers in the answer that the run summary doesn't contain. */
  unmatched?: string[]
  used: number
  cap: number
}

/** A risk the simulation can't see, such as a law or app store rule. Unverified: something to check. */
export interface BlindSpot {
  area: 'legal' | 'platform' | 'advertising' | 'safety' | 'market' | 'other'
  risk: string
  why: string
}

/** The part of the run an AI finding or step comes from. Checked by the server against the run. */
export type AuditSource = 'paying' | 'guesses' | 'stability' | 'price' | 'test' | 'backtest' | 'plan' | 'drivers' | 'evidence' | 'ideaCheck'

/** One finding or caveat in the AI audit: a short sentence first, then the numbers behind it. */
export interface AuditPoint {
  point: string
  detail: string
  /** Missing on audits saved before sources existed. */
  source?: AuditSource
}

export interface AuditStep {
  step: string
  source?: AuditSource
}

/**
 * The AI write-up of one run, the only one the app makes. Every item cites a part of the run, and
 * the server has already removed any text with a number the run doesn't contain. Advice only.
 */
export interface Audit {
  take: string
  findings: AuditPoint[]
  caveats: AuditPoint[]
  doNext: AuditStep[]
  blindSpots: BlindSpot[]
  dropped: { unsourced: number; numbers: number }
  /** Fields withheld from the model because they looked like instructions to it. */
  screened: number
}

/**
 * The AI idea check: the answers it coded from the brief with the reference set's rules, and its own
 * read. The app's verdict comes from the calibrated model; these answers only fill gaps in it.
 */
export interface Judge {
  answers: {
    pain: { value: 'low' | 'medium' | 'high'; why: string }
    competition: { value: 'none' | 'weak' | 'strong'; why: string }
    unitEconomics: { value: 'good' | 'thin' | 'unknown'; why: string }
    regulation: { value: 'none' | 'some' | 'heavy'; why: string }
    subsidy: { value: boolean; why: string }
  }
  verdict: 'weak' | 'tossup' | 'promising'
  take: string
  forIt: string[]
  against: string[]
  mustBeTrue: string[]
  comparables: Array<{ name: string; outcome: 'scaled' | 'failed' | 'mixed'; similarity: string }>
  dropped: number
  screened: number
}

const TOKEN_KEY = 'cruciblefish.apiToken'
export const getApiToken = () => sessionStorage.getItem(TOKEN_KEY) ?? ''
export const setApiToken = (t: string) => (t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY))

/** Longest the browser waits for one API call. The server's own provider timeouts are shorter. */
const CLIENT_TIMEOUT_MS = 120_000

async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = getApiToken()
  let res: Response
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
    })
  } catch (e) {
    // fetch rejects only for network failures and timeouts; say which, and that nothing was lost.
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error('The server took too long to answer. Your inputs are kept; try again.')
    throw new Error(navigator.onLine === false ? 'You are offline. Your inputs are kept; reconnect and try again.' : 'Could not reach the server. Your inputs are kept; try again.')
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (res.status === 401) throw new Error('This server needs an API access token. Enter it under Run settings.')
  if (res.status === 429) throw new Error(data.error ?? 'Too many requests. Wait a few minutes and try again.')
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`)
  return data
}

export interface AutofillResult {
  url: string
  fields: Partial<Pick<Brief, 'ideaName' | 'targetUsers' | 'coreOffer' | 'currentWorkaround' | 'region'>>
  market: { buyer?: MarketInputs['buyer']; pricePerMonth?: number }
  readAt: string
  injectionWarning: boolean
}

/**
 * The brief as sent to the AI. "Change to test" was removed from the form, so a brief saved with
 * one would otherwise send text the founder can no longer see or edit.
 */
const sendable = ({ proposedChange: _hidden, ...brief }: Brief) => brief

export const api = {
  status: () => call<ApiStatus>('/api/status'),
  aiAssist: (brief: Brief, depth: DepthTier, maxCalls: number, facts: Array<{ claim: string; quote: string }>) =>
    call<{ segmentAdjust: SegmentAdjust; rationale: Record<string, string>; calls: number; cap: number }>('/api/ai-assist', { brief: sendable(brief), depth, maxCalls, facts }),
  evidence: (brief: Brief, readPages: boolean) => call<MarketEvidence>('/api/evidence', { brief: sendable(brief), readPages }),
  autofill: (url: string) => call<AutofillResult>('/api/autofill', { url }),
  guide: (question: string, history: Array<{ q: string; a: string }>, asked: number, context: unknown) =>
    call<GuideAnswer>('/api/guide', { question, history, asked, context }),
  audit: (context: unknown) => call<Audit>('/api/audit', { context }),
  judge: (brief: Brief, facts: Array<{ claim: string; quote: string }>) => call<Judge>('/api/judge', { brief: sendable(brief), facts }),
}
