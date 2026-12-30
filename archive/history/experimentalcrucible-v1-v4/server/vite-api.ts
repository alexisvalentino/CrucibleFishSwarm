import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/**
 * Dev-only: serve /api/* from the same Web-standard handlers Vercel deploys,
 * so `npm run dev` exercises the real server code. Keys come from .env.local.
 */
export function devApi(env: Record<string, string>): Plugin {
  return {
    name: 'cruciblefish-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url ?? ''
        if (!url.startsWith('/api/')) return next()
        const name = url.slice(5).split('?')[0]
        if (!/^[a-z-]+$/.test(name)) return next()
        const { defaultDeps, handle } = (await server.ssrLoadModule('/server/http.ts')) as typeof import('./http')
        const h = (await server.ssrLoadModule('/server/handlers.ts')) as typeof import('./handlers')
        const routes: Record<string, (r: Request, d: ReturnType<typeof defaultDeps>) => Promise<Response>> = {
          status: h.status,
          'ai-assist': h.aiAssist,
          evidence: h.evidence,
          guide: h.guide,
          audit: h.audit,
          judge: h.judge,
          autofill: ((await server.ssrLoadModule('/server/autofill.ts')) as typeof import('./autofill')).autofill,
        }
        const fn = routes[name]
        if (!fn) return next()
        // A browser that reloads or closes mid-request aborts the socket. Without this catch the
        // rejected promise is unhandled and takes the whole dev server down.
        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const request = new Request(`http://localhost${url}`, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          })
          const deps = { ...defaultDeps(), env: { ...process.env, ...env } }
          const out = await handle((r) => fn(r, deps))(request)
          if (res.destroyed) return
          res.statusCode = out.status
          out.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await out.arrayBuffer()))
        } catch (e) {
          if (res.destroyed || (e as NodeJS.ErrnoException).code === 'ECONNRESET') return
          server.config.logger.error(`[dev api] ${name}: ${e instanceof Error ? e.message : String(e)}`)
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('content-type', 'application/json')
          }
          res.end(JSON.stringify({ error: 'Dev API error' }))
        }
      })
    },
  }
}
