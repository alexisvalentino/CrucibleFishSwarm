import type { OfficeMilestone } from '../server/officeMilestone'
export type { OfficeMilestone }

export interface AgentSkill {
  slug: string
  title: string
  description: string
  file: string
  content: string
}

export interface AgentProfile {
  id: string
  name: string
  role: string
  status: 'lead' | 'core' | 'optional'
  summary: string
  waveRole: string
  primaryArtifacts: string[]
  suggestedTier: string
  tier: 'orchestrator' | 'specialist' | 'fast'
  model: string
  temperature: number
  webGrounding: boolean
  waves: number[]
  animal: string
  color: string
  avatar: string
  systemPrompt: string
  skills: AgentSkill[]
}

export interface RagChunkResult {
  id: string
  docId: string
  docTitle: string
  heading: string
  breadcrumb: string
  tags: string[]
  score: number
  snippet: string
  text: string
}

export interface RagStats {
  documentCount: number
  chunkCount: number
  totalChars: number
  documents: Array<{
    docId: string
    filename: string
    title: string
    chunkCount: number
    charCount: number
    tags: string[]
  }>
  tagCounts: Record<string, number>
}

export type CompatibleProviderMode = 'openai-compatible' | 'anthropic-compatible'
export type ProviderMode = 'gemini' | 'offline' | CompatibleProviderMode
export interface SavedProviderProfile {
  mode: CompatibleProviderMode
  baseUrl: string
  model: string
  fastModel?: string
  fallbackModel?: string
  searchConfigured?: boolean
  braveSearchConfigured?: boolean
  nativeSearch?: 'auto' | 'brave' | 'browser-harness' | 'openrouter-plugin' | 'anthropic-server-tool' | 'openai-responses'
}

export interface ProviderReadiness {
  model: string
  checks: {
    streaming: { status: 'passed' | 'buffered' | 'failed'; message?: string }
    structuredOutput: { status: 'passed' | 'failed'; message?: string }
  }
}

export interface ProviderStatus {
  providerMode: ProviderMode
  providerSettings: 'web' | 'desktop' | 'disabled'
  savedProviders: SavedProviderProfile[]
  geminiModels?: { orchestrator: string; fast: string }
}

export interface HealthResponse extends Partial<ProviderStatus> {
  ok: boolean
  geminiConfigured: boolean
  models: { orchestrator: string; specialist: string; fast: string }
  ephemeralDefault: boolean
  sandboxEnabled: boolean
  sandboxTimeoutSeconds: number
  maxParallelAgents: number
  maxRunTokens: number
  rag: RagStats
  agentCount: number
  skillCount: number
}

export interface IntakeSectionDef {
  key: string
  number: number
  title: string
  fields: string[]
  description: string
}

export interface IntakeState {
  sections: Record<string, 'missing' | 'captured' | 'defaulted_na'>
  draft: {
    ideaName: string
    coreOffer: string
    region: string
    websiteUrl: string | null
    profileSize: number
    rulesProfiles: number
    writtenProfileCount: number
    seed: number
    ephemeral: boolean
    includeMaya: boolean
    disclosedDefaults: string[]
    coding: {
      buyer: string
      frequency: string
      currency: string
      pricing: { model: string; amount: number }
      channel: string
      switching: string
      pain: string
    }
  }
  turnsCompleted: number
  readyForConfirmation: boolean
  reRunRequested?: boolean
  confirmed: boolean
}

export interface DelegationReply {
  fromAgentId: string
  toAgentId: string
  toAgentName: string
  toAgentRole: string
  toAgentAvatar: string
  task: string
  reply: string
  ragSources: Array<{ id: string; heading: string; docTitle: string; score: number }>
  timestamp: string
}

export interface ChatMessage {
  id: string
  agentId: string
  role: 'user' | 'assistant' | 'system'
  senderName: string
  senderAvatar?: string
  content: string
  timestamp: string
  ragSources?: Array<{ id: string; heading: string; docTitle: string; score: number }>
  delegations?: DelegationReply[]
  runId?: string
  pdfUrl?: string
  pdfFilename?: string
  briefPdfUrl?: string
  briefPdfFilename?: string
  chartUrls?: string[]
  confirmationGateReady?: boolean
  confirmationDraft?: string
  qaVerdict?: string
  wave?: number
  badgeLabel?: string
  kind?: 'dispatch' | 'deliverable' | 'handoff'
}

export interface AgentHandoffLog {
  id: string
  wave: number
  fromAgentId: string
  fromName: string
  fromAvatar: string
  toAgentId: string
  toName: string
  toAvatar: string
  summary: string
  artifacts: string[]
  timestamp: string
}

export interface AgentWorkStream {
  runId: string
  agentId: string
  wave: number
  active: boolean
  stepLabel: string
  streamText: string
  steps: string[]
  updatedAt: string
}

export interface WaveTask {
  id: string
  wave: number
  agentId: string
  agentName: string
  label: string
  artifacts: string[]
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped'
  startedAt?: string
  finishedAt?: string
  error?: string
  tokensUsed?: number
}

export interface RunLogEntry {
  timestamp: string
  level: 'info' | 'warn' | 'error'
  wave?: number
  agentId?: string
  message: string
}

export interface CrucibleRunState {
  runId: string
  title: string
  pdfFilename?: string
  briefPdfFilename?: string
  status: 'created' | 'running' | 'completed' | 'failed' | 'cancelled'
  currentWave: number
  ephemeral: boolean
  includeMaya: boolean
  seed: number
  mode: 'gemini' | 'byok' | 'deterministic_offline'
  providerBinding?: { mode: ProviderMode; model?: string; webResearch: boolean }
  createdAt: string
  updatedAt: string
  totalTokens: number
  verdict?: string
  qaVerdict?: string
  finalSummary?: string
  tasks: WaveTask[]
  logs: RunLogEntry[]
  handoffs?: AgentHandoffLog[]
  milestones?: OfficeMilestone[]
  artifacts: Array<{ path: string; size: number; type: string }>
}

export interface SavedSessionSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  activeRunId: string | null
  runStatus: 'draft' | 'running' | 'completed' | 'failed' | 'cancelled'
  verdict?: string
  pdfFilename?: string
  messageCount: number
}

export interface ChatBootstrap {
  sessionId: string
  offlineMode: boolean
  sessionTitle: string
  sessions: SavedSessionSummary[]
  ephemeral: boolean
  includeMaya: boolean
  activeRunId: string | null
  intake: IntakeState
  intakeSections: IntakeSectionDef[]
  threads: Record<string, ChatMessage[]>
}
