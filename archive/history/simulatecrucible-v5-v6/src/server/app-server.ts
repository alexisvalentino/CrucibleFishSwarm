// One local HTTP server on 127.0.0.1. /mcp is the Model Context Protocol endpoint the Harness connects to.
// /api/* is the read-only JSON the desktop window uses. Both need the bearer token. Nothing listens beyond loopback.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { RunService } from '../core/service'
import { registerTools } from './tools'
import { UiState } from './ui-state'
import { registerTractionTools, TractionStore } from './traction-tools'
import { ASK_JOJO_BRIEF } from '../core/traction'
import { askJojoStudyPlan } from '../core/ask-jojo-study'
import { comparisonTemplate } from '../core/synthetic-comparison'
import { Conversation } from './conversation'
import { buildChart, availableCharts } from '../charts/build'
import { computeValidation, type Validation } from '../quant/validation'
import { buildFacts } from '../core/facts'
import { telemetry, byArchetype, churnReasons, crowdVsRules } from '../core/personas'

export interface AppServerOptions {
  dataDir: string
  referenceFile: string
  port?: number
  /** Fixed token for tests. Normally loaded from, or written to, data/secrets/token.txt. */
  token?: string
}

export interface AppServer {
  port: number
  token: string
  url: string
  service: RunService
  ui: UiState
  close(): Promise<void>
}

const MAX_BODY = 2_000_000

function loadToken(dir: string): string {
  const f = path.join(dir, 'secrets', 'token.txt')
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim()
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const t = randomBytes(24).toString('hex')
  fs.writeFileSync(f, t, { mode: 0o600 })
  return t
}

function authorised(req: http.IncomingMessage, token: string): boolean {
  const h = req.headers.authorization ?? ''
  const given = h.startsWith('Bearer ') ? h.slice(7) : ''
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new Error('request too large')
    chunks.push(c as Buffer)
  }
  const s = Buffer.concat(chunks).toString('utf8')
  return s ? JSON.parse(s) : undefined
}

export async function startAppServer(opts: AppServerOptions): Promise<AppServer> {
  const service = new RunService(path.join(opts.dataDir, 'runs'), opts.referenceFile)
  const ui = new UiState()
  const traction = new TractionStore(path.join(opts.dataDir, 'traction'))
  const conversation = new Conversation(opts.dataDir)
  const token = opts.token ?? loadToken(opts.dataDir)
  let validation: Validation | null = null
  const getValidation = () => (validation ??= computeValidation(service.referenceCases))

  const send = (res: http.ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      // Reject requests that carry a foreign Origin: a web page in the user's browser must not drive this server.
      const origin = req.headers.origin
      if (origin && !/^(file:\/\/|null|http:\/\/127\.0\.0\.1(:\d+)?|http:\/\/localhost(:\d+)?)$/.test(origin)) return send(res, 403, { error: 'origin not allowed' })
      if (!authorised(req, token)) return send(res, 401, { error: 'missing or wrong token' })

      if (url.pathname === '/mcp') {
        // Stateless: one fresh server and transport per request. Tools hold no per-connection state.
        const mcp = new McpServer({ name: 'crucible-fish', version: '0.1.0' })
        registerTools(mcp, service, ui, getValidation, conversation)
        registerTractionTools(mcp, traction)
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => { void transport.close(); void mcp.close() })
        await mcp.connect(transport)
        const body = req.method === 'POST' ? await readBody(req) : undefined
        await transport.handleRequest(req, res, body)
        return
      }

      if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') return send(res, 405, { error: 'method not allowed' })
      const seg = url.pathname.split('/').filter(Boolean)
      if (seg[0] !== 'api') return send(res, 404, { error: 'not found' })

      if (seg[1] === 'ui') return send(res, 200, ui.get())
      if (seg[1] === 'traction') {
        try {
          if (seg.length === 2 && req.method === 'GET') return send(res, 200, traction.list())
          if (seg.length === 2 && req.method === 'POST') {
            const { size, seed } = await readBody(req) as { size: number; seed: number }
            traction.create({ ...ASK_JOJO_BRIEF, profileSize: size }, seed)
            return send(res, 200, traction.page(seed, 0))
          }
          if (seg.length === 3 && req.method === 'GET') {
            const seed = Number(seg[2])
            return send(res, 200, traction.get(seed) ? traction.page(seed, Number(url.searchParams.get('after') ?? 0)) : null)
          }
          if (seg.length === 4 && seg[3] === 'approve' && req.method === 'POST') return send(res, 200, traction.approve(Number(seg[2])))
        } catch (e) { return send(res, 400, { error: (e as Error).message }) }
      }
      if (url.pathname === '/api/conversation/discard' && req.method === 'POST') {
        const { session, lastNumber } = await readBody(req) as { session: number; lastNumber: number }
        const removed = conversation.discardIntake(session, lastNumber)
        if (!removed) return send(res, 409, { error: 'Intake changed. Review the latest messages before discarding.' })
        ui.endIntake()
        return send(res, 200, { removed })
      }
      if (seg[1] === 'conversation' && seg.length === 2 && req.method === 'GET') return send(res, 200, conversation.intake(Number(url.searchParams.get('after') ?? 0) || 0))
      if (seg[1] === 'runs' && seg.length === 2) return send(res, 200, service.list(url.searchParams.get('history') === 'all'))
      if (seg[1] === 'validation') return send(res, 200, getValidation())
      if (seg[1] === 'runs' && seg[2]) {
        const run = service.get(seg[2])
        if (!run) return send(res, 404, { error: 'no such run' })
        if (seg.length === 4 && req.method === 'POST' && seg[3] === 'history') {
          try {
            service.updateHistory(seg[2], await readBody(req))
            return send(res, 200, { saved: true })
          } catch (e) { return send(res, 400, { error: (e as Error).message }) }
        }
        if (seg.length === 4 && req.method === 'POST' && seg[3] === 'duplicate') {
          return send(res, 200, { runId: service.duplicate(seg[2]) })
        }
        if (seg.length === 3 && req.method === 'GET') return send(res, 200, run)
        if (seg[3] === 'completion' && req.method === 'GET') return send(res, 200, service.runCompletion(seg[2]))
        if (seg[3] === 'synthetic-comparisons') {
          try {
            if (seg[4] === 'template' && req.method === 'GET') return send(res, 200, comparisonTemplate(run))
            if (seg.length === 4 && req.method === 'GET') return send(res, 200, run.syntheticComparisons ?? [])
            if (seg.length === 4 && req.method === 'POST') return send(res, 200, service.saveSyntheticComparison(run.id, await readBody(req)))
          } catch (e) { return send(res, 400, { error: (e as Error).message }) }
        }
        if (seg[3] === 'study') {
          try {
            if (seg.length === 4 && req.method === 'GET') return send(res, 200, service.studyView(seg[2]))
            if (seg.length === 4 && req.method === 'POST') {
              const { plan, seed } = await readBody(req) as { plan: unknown; seed: number }
              return send(res, 200, service.studyPrepare(seg[2], plan, seed))
            }
            if (seg[4] === 'ask-jojo' && req.method === 'POST') {
              service.studyPrepare(seg[2], askJojoStudyPlan({ target: run.brief.targetUsers, region: run.brief.region, scope: run.brief.geographyScope, days: run.settings.days, profiles: run.settings.profiles }), 20261218)
              return send(res, 200, service.studyView(seg[2]))
            }
            if (seg[4] === 'fork' && req.method === 'POST') {
              const view = service.studyView(seg[2])
              if (!view) throw new Error('No study to fork')
              const child = service.forkStudy(seg[2], `${run.title.slice(0, 100)} · Study variant`, view.study.plan, view.study.seed)
              ui.show(child.id)
              return send(res, 200, { runId: child.id })
            }
            if (seg[4] === 'approve-run' && req.method === 'POST') {
              service.studyApprove(seg[2]); service.studyRun(seg[2])
              return send(res, 200, service.studyView(seg[2]))
            }
            if (seg[4] === 'repeat' && req.method === 'POST') {
              service.studyRepeat(seg[2])
              return send(res, 200, service.studyView(seg[2]))
            }
          } catch (e) { return send(res, 400, { error: (e as Error).message }) }
        }
        if (seg[3] === 'delete' && req.method === 'POST') {
          const deleted = service.delete(seg[2])
          if (deleted) conversation.removeRun(seg[2])
          return send(res, 200, { deleted })
        }
        if (seg[3] === 'charts') return send(res, 200, availableCharts(run))
        if (seg[3] === 'chart' && req.method === 'POST') {
          try { return send(res, 200, buildChart(run, await readBody(req), { validation: getValidation() })) } catch (e) { return send(res, 400, { error: (e as Error).message }) }
        }
        if (seg[3] === 'pin' && req.method === 'POST') { const r = service.pin(seg[2], await readBody(req)); return send(res, 200, { pinned: r.pinned.length }) }
        if (seg[3] === 'facts') return send(res, 200, buildFacts(run))
        if (seg[3] === 'conversation') return send(res, 200, conversation.forRun(seg[2], Number(url.searchParams.get('after') ?? 0) || 0))
        if (seg[3] === 'customers') {
          if (run.adaptiveStudy && url.searchParams.get('source') !== 'written') {
            const view = service.studyView(run.id)!
            return send(res, 200, { kind: 'study', status: view.study.status, population: view.report.population,
              results: view.report.results, profiles: view.study.profiles, journeys: view.study.journeys })
          }
          return send(res, 200, { telemetry: run.personas.length ? telemetry(run.personas) : null, archetypes: byArchetype(run.personas), reasons: churnReasons(run.personas), compare: run.personas.length ? crowdVsRules(run.personas, run.result.final.p50) : null })
        }
      }
      return send(res, 404, { error: 'not found' })
    } catch (e) {
      if (!res.headersSent) send(res, 500, { error: (e as Error).message })
      else res.end()
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port ?? 0, '127.0.0.1', resolve)
  })
  const port = (server.address() as { port: number }).port
  return {
    port, token, url: `http://127.0.0.1:${port}`, service, ui,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections?.() }),
  }
}
