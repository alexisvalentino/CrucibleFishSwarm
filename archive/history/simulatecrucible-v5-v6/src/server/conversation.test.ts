import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Conversation } from './conversation'
import { registerTools } from './tools'
import type { RunService } from '../core/service'
import { UiState } from './ui-state'

const dirs: string[] = []
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'conversation-test-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const message = [{ role: 'user' as const, text: 'follow up' }]

describe('session routing', () => {
  it('discards only the reviewed intake and never reopens an older session', () => {
    const dir = temp()
    const c = new Conversation(dir)
    c.add(message, { runId: 'saved' })
    c.add(message, { startNew: true })
    const [first] = c.add(message, { startNew: true })
    const [last] = c.add(message)
    expect(c.discardIntake(first.session, first.n)).toBe(0)
    expect(c.discardIntake(last.session, last.n)).toBe(2)
    const restored = new Conversation(dir)
    expect(restored.intake().messages).toEqual([])
    expect(restored.forRun('saved').messages).toHaveLength(1)
    expect(restored.add(message)[0].n).toBeGreaterThan(last.n)
    expect(restored.attach('next')).toBe(1)
    expect(restored.discardIntake(last.session, last.n)).toBe(0)
  })
  it('deleting a run does not revive unrelated intake messages', () => {
    const c = new Conversation()
    c.add(message)
    c.add(message, { startNew: true, runId: 'removed' })
    c.removeRun('removed')
    expect(c.intake().messages).toEqual([])
  })
  it('continues routing after attach and recovers from the legacy message array', () => {
    const dir = temp()
    const c = new Conversation(dir)
    c.add(message)
    expect(c.attach('a')).toBe(1)
    expect(c.add(message)[0].runId).toBe('a')
    const restored = new Conversation(dir)
    expect(restored.activeRunId).toBe('a')
    expect(restored.add(message)[0].runId).toBe('a')
  })
  it('infers the latest assigned target in legacy logs, ignoring older sessions', () => {
    const dir = temp()
    const rows = [
      { n: 1, at: '', session: 1, ...message[0], runId: 'old' },
      { n: 2, at: '', session: 2, ...message[0], runId: 'a' },
      { n: 3, at: '', session: 2, ...message[0], runId: 'b' },
      { n: 4, at: '', session: 2, ...message[0] },
    ]
    fs.writeFileSync(path.join(dir, 'conversation.json'), JSON.stringify(rows))
    const c = new Conversation(dir)
    expect(c.activeRunId).toBe('b')
    expect(c.attach('c')).toBe(1)
    expect(new Conversation(dir).add(message)[0].runId).toBe('c')
    expect(c.forRun('old').messages).toHaveLength(1)
    expect(c.forRun('b').messages).toHaveLength(1)
  })
  it('does not leak routes between mixed sessions, including after restart', () => {
    const dir = temp()
    let c = new Conversation(dir)
    c.add(message, { runId: 'a' })
    expect(c.add(message, { startNew: true })[0].runId).toBeUndefined()
    c = new Conversation(dir)
    expect(c.activeRunId).toBeUndefined()
    c.attach('b')
    c.add(message, { runId: 'c' })
    expect(c.add(message)[0].runId).toBe('c')
    expect(c.forRun('a').messages).toHaveLength(1)
    expect(c.forRun('b').messages).toHaveLength(1)
    expect(c.add(message, { startNew: true, runId: 'd' })[0].runId).toBe('d')
    expect(c.add(message)[0].runId).toBe('d')
  })
  it('persists attach with no intake, without rewriting historical assignments', () => {
    const dir = temp()
    let c = new Conversation(dir)
    c.attach('a')
    c = new Conversation(dir)
    expect(c.add(message)[0].runId).toBe('a')
    expect(c.attach('b')).toBe(0)
    c = new Conversation(dir)
    expect(c.activeRunId).toBe('b')
    expect(c.add(message)[0].runId).toBe('b')
    expect(c.forRun('a').messages).toHaveLength(1)
    c.add(message, { startNew: true })
    expect(new Conversation(dir).activeRunId).toBeUndefined()
    expect(fs.readdirSync(dir)).toEqual(['conversation.json'])
  })
  it('preserves more than 1500 messages and their numbering on restart', () => {
    const dir = temp()
    const c = new Conversation(dir)
    c.add(Array.from({ length: 1601 }, () => message[0]), { runId: 'a' })
    const restored = new Conversation(dir)
    expect(restored.forRun('a').messages).toHaveLength(1601)
    expect(restored.forRun('a').messages[0].n).toBe(1)
    expect(restored.add(message)[0].n).toBe(1602)
  })
})

function tools(c: Conversation) {
  const handlers: Record<string, (args: any) => Promise<any>> = {}
  const server = { registerTool: (name: string, _config: unknown, handler: any) => { handlers[name] = handler } }
  const get = vi.fn((id: string) => id === 'deleted' ? undefined : { id })
  const ui = new UiState()
  const chat = vi.spyOn(ui, 'chat')
  registerTools(server as unknown as McpServer, { get } as unknown as RunService, ui, () => { throw new Error('unused') }, c)
  return { say: handlers.say, get, chat }
}

describe('say effective route', () => {
  it('keeps routed followups out of intake focus', async () => {
    const c = new Conversation()
    c.add(message)
    c.attach('a')
    const t = tools(c)
    await t.say({ messages: message })
    expect(t.get).toHaveBeenCalledWith('a')
    expect(t.chat).not.toHaveBeenCalled()
    expect(c.forRun('a').messages).toHaveLength(2)
  })
  it('rejects stale inferred routes before adding, but allows a new session', async () => {
    const c = new Conversation()
    c.add(message, { runId: 'deleted' })
    const t = tools(c)
    expect((await t.say({ messages: message })).isError).toBe(true)
    expect(c.forRun('deleted').messages).toHaveLength(1)
    await t.say({ messages: message, startNew: true })
    expect(c.intake().messages).toHaveLength(1)
    expect(t.chat).toHaveBeenCalledOnce()
  })
})
