// Shared shapes for a stored run. Everything the UI, the charts and the MCP tools show is read from a RunRecord.
import type { EnsembleResult, Brief } from '../engine/types'
import type { CheckAnswers, ReferenceResult } from '../engine/reference'

/** What kind of thing is being validated. Changes the wording of the brief and the next-step advice, not the engine. */
export type Mode = 'new_startup' | 'new_product' | 'existing_initiative' | 'change'

export const MODE_LABEL: Record<Mode, string> = {
  new_startup: 'New startup idea',
  new_product: 'New product from an existing company',
  existing_initiative: 'Initiative inside an existing business',
  change: 'Change to something already live',
}

export const ARCHETYPES = [
  'HAIR_ON_FIRE_POWER_USER',
  'PRAGMATIC_URBAN_MAINSTREAM',
  'SKEPTICAL_INCUMBENT_LOYALIST',
  'PRICE_SENSITIVE_FREE_RIDER',
  'B2B_SUPPLY_SIDE_PARTNER',
] as const
export type Archetype = (typeof ARCHETYPES)[number]

export const ARCHETYPE_LABEL: Record<Archetype, string> = {
  HAIR_ON_FIRE_POWER_USER: 'Power user',
  PRAGMATIC_URBAN_MAINSTREAM: 'Urban mainstream',
  SKEPTICAL_INCUMBENT_LOYALIST: 'Skeptical loyalist',
  PRICE_SENSITIVE_FREE_RIDER: 'Price-sensitive',
  B2B_SUPPLY_SIDE_PARTNER: 'Partner / supply side',
}

export const ACTIONS = ['ADOPT_AND_EVANGELIZE', 'ADOPT_PASSIVELY', 'POST_FRICTION_COMPLAINT', 'INFLUENCED_TO_CHURN', 'BOUNCE_IMMEDIATELY', 'CONVERT_TO_PAID'] as const
export type Action = (typeof ACTIONS)[number]
export const ACTIVE_ACTIONS: readonly Action[] = ['ADOPT_AND_EVANGELIZE', 'ADOPT_PASSIVELY', 'CONVERT_TO_PAID']

export type Status = 'PAYING_CHAMPION' | 'FREE_ACTIVE_DATA_CONTRIBUTOR' | 'CHURNED_PERMANENTLY'
export type InfluenceRole = 'VOCAL_KOL' | 'ACTIVE_COMMENTER' | 'SILENT_LURKER'

/** One written customer (V1 shape). Written by the Harness model; checked by validatePersona. */
export interface Persona {
  id: number
  name: string
  age: number
  locationCity: string
  occupation: string
  monthlyDisposableBudgetLocal: string
  archetype: Archetype
  socialInfluenceRole: InfluenceRole
  specificIdentityContext: string
  incumbentToolsUsed: string[]
  round1Day1Action: Action
  round1ReactionNote: string
  round2Day14Action: Action
  round2SocialContagionNote: string
  round3Day30Action: Action
  round3Day30ReactionNote: string
  episodicMemoryLog: [string, string, string]
  favoriteFeature: string
  mostHatedFeature: string
  willingnessToPayMonthlyUsdDay14: number
  willingnessToPayMonthlyUsdDay30: number
  finalLifecycleStatus: Status
}

export interface Thread {
  threadId: string
  round: 1 | 2 | 3
  authorPersonaId: number
  authorName: string
  postTitleOrHook: string
  postBody: string
  sentiment: 'VIRAL_PRAISE' | 'SKEPTICAL_CRITIQUE' | 'CHURN_CASCADE_TRIGGER'
  triggeredByFeature: string
  influencedPersonaIds: number[]
}

export interface Audit {
  headline: string
  /** Each finding names the run field it comes from. */
  findings: Array<{ text: string; basis: string; severity: 'info' | 'watch' | 'risk' }>
  risks: string[]
  nextSteps: Array<{ action: string; why: string; basis: string }>
  writtenAt: string
}

export interface Analog {
  relevance?: import('../quant/relevance').RelevanceScore
  matchType?: import('../quant/relevance').MatchType
  components?: Record<string, number | null>
  reasons?: string[]
  differences?: string[]
  missing?: string[]
  caseId: string
  name: string
  market: string
  launch: string
  direction: 'positive' | 'negative'
  distance: number
  sharedAnswers: string[]
  outcomeSummary: string
  outcomeSourceUrl?: string
}

export interface EvidenceGroup { count: number; positive: number; analogs: Analog[] }
export interface QuantEvidence {
  groups: Record<'direct' | 'adjacent' | 'structural', EvidenceGroup>
  coverageNote: string
  broadBaselineWarning: string
}
export interface QuantSuggestion {
  risk: string
  test: string
  stopCondition: string
  basis: { scope: 'brief' | 'direct' | 'adjacent' | 'structural'; caseIds: string[]; sourceUrls: string[] }
}
export interface QuantSummary {
  validationScope?: { requested: string; kind: 'global' | 'region' | 'country'; eligible: number; total: number; status: 'scoped' | 'insufficient' | 'unrecognized' | 'global'; note: string }
  evidence?: QuantEvidence
  suggestions?: QuantSuggestion[]
  idea: ReferenceResult
  /** Model probability relative to the balanced reference set, with a bootstrap interval from refitting. */
  probability: { p: number; low: number; high: number; note: string }
  analogs: Analog[]
  analogShare: { positive: number; total: number }
  calibration: { cases: number; positives: number; heldOutAuc: number; heldOutAuc90: [number, number]; heldOutBrier: number; baseRateBrier: number }
  monteCarlo: { draws: number; p10: number; p50: number; p90: number; probAbove5: number; probAbove15: number; samples: number[] }
}

export interface CodedAnswer {
  field: string
  value: string
  /** The sentence in the brief that justifies the value, or "default" when nobody answered. */
  because: string
}

export interface ChatTurn {
  at: string
  question: string
  kind: 'answer' | 'advice' | 'refused'
  answer: string
  citations: string[]
}

export interface HistoryFields {
  favorite?: boolean
  inArchive?: boolean
  duplicateOf?: string
}

export interface RunRecord extends HistoryFields {
  reviewDepth?: 'standard' | 'deep'
  adaptiveStudy?: import('./adaptive-study').AdaptiveStudy
  syntheticComparisons?: import('./synthetic-comparison').SyntheticComparison[]
  operationalContext?: { status: 'live'; basis: 'user_reported'; recordedAt: string }
  archived?: { currentRunId: string; recordedAt: string; reason: string }
  scenarioDrafts?: import('./scenario').ScenarioDraft[]
  populationConfig?: import('../engine/types').CohortPriors
  /** Optional on legacy runs; plans and observations are append-only, never model training. */
  experiments?: import('./experiment').ExperimentRecords
  marketEvidence?: import('./market-evidence').MarketRecords
  marketLink?: { runId: string; evidenceId: string; mappings: Record<string, string[]>; because: Record<string, string> }
  /** Optional for old runs. Append-only extractions and explicit approval events. */
  realworld?: import('./realworld').RealworldRecords
  id: string
  title: string
  mode: Mode
  createdAt: string
  updatedAt: string
  brief: Brief
  /** The create_run input, kept so a what-if can rerun it with changes. */
  input?: unknown
  /** Set on a what-if: the run it was copied from and what changed. */
  parent?: { id: string; changes: string }
  coding: CodedAnswer[]
  answers: CheckAnswers
  /** Run settings. */
  settings: { seeds: number; profiles: number; days: number }
  result: EnsembleResult
  quant: QuantSummary
  personas: Persona[]
  threads: Thread[]
  audit?: Audit
  /** Optional persisted Harness founder plan for legacy-run compatibility. */
  founderPlan?: import('./founder-plan').FounderPlan
  /** Explicit disposition for the final run-specific request, when one was supplied. */
  specialRequestResolution?: { status: 'fulfilled' | 'partial' | 'unsupported'; note: string; updatedAt: string }
  chat: ChatTurn[]
  /** Pinned chart specs, see charts/spec.ts. */
  pinned: unknown[]
  notes: string[]
}

export interface RunSummary extends HistoryFields {
  id: string
  title: string
  mode: Mode
  createdAt: string
  action: string
  p50: number
  verdict: string
  personas: number
  studyProfiles?: number
  studyStatus?: 'draft' | 'approved' | 'complete'
}

