// Checkpoint metadata only. This type is shared with the browser via a type-only
// import. Never collect prompt content, model output, errors or provider secrets.
export interface OfficeMilestone {
  at: string
  agentId: string
  wave: number
  kind: 'start' | 'done' | 'failed' | 'stop' | 'resume' | 'halt' | 'finish'
    | 'search' | 'local' | 'web' | 'unverified' | 'fallback'
    | 'batch' | 'batchDone' | 'profiles' | 'special' | 'specialDone' | 'charts' | 'stamp'
  taskId?: string
  count?: number
  total?: number
}