import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { CURRENCIES, type Currency } from '../src/engine/market'

/** Compare secrets in constant time. Hashing first makes the lengths equal. */
export function safeEqual(a: string, b: string): boolean {
  const h = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(h(a), h(b))
}

export interface Deps {
  fetch: typeof fetch
  env: Record<string, string | undefined>
  now?: () => Date
  /** Wait before a retry. Tests pass a no-op so retries don't slow them down. */
  sleep?: (ms: number) => Promise<void>
}

export const defaultDeps = (): Deps => ({ fetch: globalThis.fetch.bind(globalThis), env: process.env })

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

const MAX_BODY = 64_000

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/**
 * Refuse requests another site's page sent. Browsers send Sec-Fetch-Site and Origin on cross-site
 * POSTs, so a page elsewhere can't spend this server's provider credit through a visitor's browser.
 * Requests without either header (curl, server to server) pass; the shared token covers those.
 */
export function checkSameSite(req: Request) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'Requests from other sites are not allowed.')
  const origin = req.headers.get('origin')
  if (!origin) return
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host).split(',')[0].trim().toLowerCase()
  let from = ''
  try {
    from = new URL(origin).host.toLowerCase()
  } catch {
    /* 'null' or junk: treated as another site */
  }
  if (from !== host) throw new HttpError(403, 'Requests from other sites are not allowed.')
}

/** Reject cross-site, oversized or malformed bodies, enforce the optional shared token, and validate with Zod. */
export async function readBody<T extends z.ZodType>(req: Request, schema: T, deps: Deps): Promise<z.infer<T>> {
  checkSameSite(req)
  const token = deps.env.CRUCIBLE_API_TOKEN
  if (token && !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${token}`)) throw new HttpError(401, 'Missing or invalid API token.')
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.')
  const text = await req.text()
  if (text.length > MAX_BODY) throw new HttpError(413, 'Request body too large.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Body must be JSON.')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, `Invalid request: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'body'} ${i.message}`).join('; ')}`)
  return parsed.data
}

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    try {
      return await fn(req)
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status)
      // Never echo provider errors verbatim: they can include request details.
      console.error('[api]', e instanceof Error ? e.message : e)
      return json({ error: 'Upstream request failed. Try again or check the server configuration.' }, 502)
    }
  }
}

/** Strip obvious contact details from free text before it leaves the server. */
export function redact(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, '[number]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[phone]')
}

/** A required text field: trimmed, not blank, capped. */
const required = (max: number) => z.string().trim().min(1, 'is required').max(max)

export const BriefSchema = z.object({
  ideaName: required(120),
  targetUsers: required(400),
  coreOffer: required(800),
  currentWorkaround: required(400),
  websiteUrl: z.string().max(300).optional(),
  notes: z.string().max(1500).optional(),
  currentOffering: z.string().max(800).optional(),
  proposedChange: z.string().max(400).optional(),
  /** Where the idea launches first. Empty or missing means global. */
  region: z.string().max(120).optional(),
  market: z
    .object({
      buyer: z.enum(['consumer', 'smb', 'enterprise', 'developer']),
      pricePerMonth: z.number().min(0).max(100_000),
      frequency: z.enum(['daily', 'weekly', 'monthly', 'rarely']),
      trustRisk: z.boolean(),
      // Amounts are in `currency`, so the cap is wide enough for currencies like IDR or VND.
      currentSpend: z.number().min(0).max(1e9).optional(),
      pricing: z
        .object({
          model: z.enum(['subscription', 'one_time', 'commission', 'per_use', 'per_seat', 'freemium', 'free']),
          amount: z.number().min(0).max(1e9),
          period: z.enum(['month', 'year']).optional(),
          takeRate: z.number().min(0).max(100).optional(),
          orderValue: z.number().min(0).max(1e9).optional(),
          perMonth: z.number().min(0).max(10_000).optional(),
          feePaidBy: z.enum(['buyer', 'provider']).optional(),
          seats: z.number().int().min(0).max(100_000).optional(),
          freeKind: z.enum(['tier', 'trial']).optional(),
          trialDays: z.number().int().min(0).max(365).optional(),
          revenuePerUser: z.number().min(0).max(1e9).optional(),
        })
        .optional(),
      currency: z.enum(CURRENCIES as [Currency, ...Currency[]]).optional(),
      pain: z.enum(['low', 'medium', 'high']).optional(),
      switching: z.enum(['easy', 'some', 'hard']).optional(),
      channel: z.enum(['unsure', 'warm', 'community', 'paid', 'sales']).optional(),
      trustKinds: z.array(z.enum(['money', 'home', 'children', 'health', 'data'])).max(5).optional(),
      regulated: z.array(z.enum(['tobacco', 'alcohol', 'gambling', 'medicine', 'finance', 'weapons', 'adult'])).max(7).optional(),
      supply: z
        .object({
          needed: z.number().int().min(1).max(100_000),
          atStart: z.number().int().min(0).max(100_000),
          readiness: z.enum(['keen', 'some', 'hard']),
        })
        .optional(),
      /** Answers read only by the idea check. */
      reference: z
        .object({
          competition: z.enum(['none', 'weak', 'strong']).optional(),
          regulation: z.enum(['none', 'some', 'heavy']).optional(),
          subsidy: z.boolean().optional(),
          unitEconomics: z.enum(['good', 'thin', 'unknown']).optional(),
        })
        .optional(),
    })
    .optional(),
})

/** The launch region, or "Global" when none is given. */
export const regionOf = (b: { region?: string }) => b.region?.trim() || 'Global'

export const redactBrief = (b: z.infer<typeof BriefSchema>) =>
  Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'string' ? redact(v) : v])) as z.infer<typeof BriefSchema>
