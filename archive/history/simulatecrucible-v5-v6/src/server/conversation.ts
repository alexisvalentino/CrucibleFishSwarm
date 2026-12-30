// A copy of the chat held in the Harness, so the window can show it next to the run it produced. The Harness chat is
// the real conversation; this is only what the agent posts with the `say` tool. Kept in data/conversation.json.
//
// Messages posted before a run exists (the intake questions) have no runId. When create_run makes the run, they are
// attached to it, so the whole conversation then lives in that run's Harness chat tab.
import fs from 'node:fs'
import path from 'node:path'

export interface ChatMessage { n: number; at: string; session: number; role: 'user' | 'agent'; text: string; runId?: string }

// Only needed when attach changes the route without a new message to encode it.
interface RouteOverride { session: number; runId: string }

export class Conversation {
  private msgs: ChatMessage[] = []
  private file: string | null
  private route?: RouteOverride
  private lastSession = 0
  private lastNumber = 0
  constructor(dir?: string) {
    this.file = dir ? path.join(dir, 'conversation.json') : null
    if (this.file && fs.existsSync(this.file)) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.file, 'utf8')) as ChatMessage[] | { messages: ChatMessage[]; route?: RouteOverride; session?: number; lastNumber?: number }
        this.msgs = Array.isArray(saved) ? saved : saved.messages
        if (!Array.isArray(this.msgs)) this.msgs = []
        if (!Array.isArray(saved)) this.route = saved.route
        this.lastSession = Math.max(this.msgs.at(-1)?.session ?? 0, Array.isArray(saved) ? 0 : saved.session ?? 0)
        this.lastNumber = Math.max(this.msgs.at(-1)?.n ?? 0, Array.isArray(saved) ? 0 : saved.lastNumber ?? 0)
      } catch { this.msgs = [] }

    }
  }

  get session() { return this.lastSession }

  /** Recover routing only from the current session, never an earlier chat. */
  get activeRunId(): string | undefined {
    if (this.route?.session === this.session) return this.route.runId
    for (let i = this.msgs.length - 1; i >= 0; i--) {
      const m = this.msgs[i]
      if (m.session !== this.session) break
      if (m.runId) return m.runId
    }
    return undefined
  }

  /** Omitted runId continues the current session's route; startNew clears it. */
  add(list: Array<{ role: 'user' | 'agent'; text: string }>, opts: { startNew?: boolean; runId?: string } = {}): ChatMessage[] {
    if (!list.length) return []
    const runId = opts.runId || (opts.startNew ? undefined : this.activeRunId)
    let session = this.session
    if (opts.startNew || session === 0) session += 1
    this.route = undefined
    let n = this.lastNumber
    const added = list.map((m): ChatMessage => ({ n: ++n, at: new Date().toISOString(), session, role: m.role, text: m.text, ...(runId ? { runId } : {}) }))
    this.msgs.push(...added)
    this.lastSession = session
    this.lastNumber = n
    this.persist()
    return added
  }

  /** Attach the latest session's intake messages to a run. Returns how many moved. */
  attach(runId: string): number {
    const s = this.session
    let moved = 0
    for (const m of this.msgs) if (m.session === s && !m.runId) { m.runId = runId; moved++ }
    this.route = undefined
    if (this.activeRunId !== runId) this.route = { session: s, runId }
    this.persist()
    return moved
  }

  /** The intake so far: messages of the latest session that no run has claimed yet. */
  intake(after = 0) {
    return { session: this.session, messages: this.msgs.filter((m) => m.session === this.session && !m.runId && m.n > after) }
  }

  /** The conversation that belongs to one run. */
  forRun(runId: string, after = 0) {
    return { runId, messages: this.msgs.filter((m) => m.runId === runId && m.n > after) }
  }

  discardIntake(session: number, lastNumber: number) {
    const pending = this.intake().messages
    if (!pending.length || session !== this.session || pending.at(-1)?.n !== lastNumber) return 0
    const kept = this.msgs.filter(m => m.session !== session || m.runId)
    this.write(kept)
    this.msgs = kept
    return pending.length
  }

  /** Remove run-linked copies when the user deletes a run; preserve other sessions. */
  removeRun(runId: string) {
    const before = this.msgs.length
    this.msgs = this.msgs.filter((m) => m.runId !== runId)
    if (this.route?.runId === runId) this.route = undefined
    if (this.msgs.length !== before || !this.route) this.persist()
  }

  private write(messages: ChatMessage[]) {
    if (!this.file) return
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const saved = this.route || messages.at(-1)?.n !== this.lastNumber
      ? { messages, route: this.route, session: this.session, lastNumber: this.lastNumber } : messages
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(saved))
    fs.renameSync(this.file + '.tmp', this.file)
  }

  private persist() {
    try { this.write(this.msgs) } catch { /* the copy is best-effort */ }
  }
}