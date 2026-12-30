import { HttpError } from './http'

/*
 * No sites are excluded from search or page reading. Google, Play Store, YouTube, Reddit and the
 * software review sites (G2, Capterra, GetApp, Software Advice) are allowed by the owner's decision,
 * made knowing that their terms may restrict automated access.
 */

/** Common prompt-injection phrasings in fetched pages. A page that matches is withheld from the model. */
const INJECTION = /ignore (all |any |the )?(previous|prior|above|earlier) (instructions|prompts?)|disregard .{0,30}instructions|you are now (a|an|the)\b|new instructions:|system prompt|<\s*\/?\s*(system|assistant)\s*>/i
export const looksLikeInjection = (text: string) => INJECTION.test(text)

/** Put in place of a withheld field, so the model sees that something was there. */
export const WITHHELD = '[withheld: this text looked like instructions to the AI]'

/**
 * Copy of `value` with every string that looks like a prompt injection replaced by WITHHELD, and how
 * many were replaced. Used on run context the browser sends, which holds the founder's text and
 * quoted web facts. Depth-capped so a hostile body can't recurse forever.
 */
export function screenInjection<T>(value: T): { value: T; screened: number } {
  let screened = 0
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') {
      if (!looksLikeInjection(v)) return v
      screened++
      return WITHHELD
    }
    if (depth > 12 || !v || typeof v !== 'object') return v
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, depth + 1)]))
  }
  return { value: walk(value, 0) as T, screened }
}

/** Words that carry no topic, so they don't count towards relevance. */
const STOP = new Set(
  ('a an and are as at be by for from has have how in is it its of on or per that the their them they this to was were what when where which who why with your you our we us can will not no more most best top new get vs ' +
    'pricing price prices month monthly competitors complaints problems reviews demand market growth 2026 ' +
    'app apps platform online through via using based booked book easy fast cheap simple smart').split(' '),
)
/** One suffix off, so "cleaning", "cleaners" and "clean" match, and "service" matches "services". */
const stem = (w: string) => w.replace(/(ings?|ers?|ies|es|ed|s|e|y)$/, '')
/** Words pages use for the same thing, after stemming: "house cleaning company" matches "home cleaning service". */
const SAME: Record<string, string> = Object.fromEntries(
  [
    ['hom', 'hous', 'household', 'apartment'],
    ['servic', 'compan', 'provid', 'agenc', 'busines'],
  ].flatMap((group) => group.map((w) => [w, group[0]])),
)
/**
 * Hyphenated words made of short parts ("part-time", "on-demand") stay one word, so "part" and "time"
 * can't add up to a match on their own. Longer compounds ("home-service", "self-driving") also count
 * as their parts, so "Home-service robots" matches a page about home robots.
 */
const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .flatMap((t) => {
      const parts = t.split('-').filter(Boolean)
      if (parts.length < 2) return parts
      return parts.some((p) => p.length > 4) ? [parts.join(''), ...parts] : [parts.join('')]
    })
const words = (s: string) =>
  new Set(
    tokens(s)
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map(stem)
      .map((w) => SAME[w] ?? w),
  )

/**
 * A result is on topic when its title and text share at least `min` topic words with `topic`
 * (fewer only when the topic has fewer). Words in `ignore`, such as the region, never count.
 */
export function isRelevant(topic: string, text: string, opts: { min?: number; ignore?: string } = {}): boolean {
  const skip = words(opts.ignore ?? '')
  const q = [...words(topic)].filter((w) => !skip.has(w))
  const need = Math.min(opts.min ?? 2, q.length)
  if (!need) return true
  const t = words(text)
  let hits = 0
  for (const w of q) if (t.has(w) && ++hits >= need) return true
  return false
}

/** One of these alone marks a shop page. */
const CART = /\b(add to (cart|bag|basket)|shopping (cart|bag)|view cart)\b/i
/** Two different ones of these mark a shop page; one alone could be a service's promo. */
const SHOP_PHRASES = /\b(shop now|shop (the|our|for|all|online)|free (shipping|delivery)|buy (now|online|it now)|(in|out of) stock|best ?sellers?|products? online|online (shop|store)|order online)\b/gi
const SHOP_HOSTS = /(^|\.)(amazon|shopee|lazada|qoo10|ebay|aliexpress|temu|carousell|etsy|walmart|ikea)\./i

/** True for product shopping or e-commerce listing pages: a known store, a cart, or several shop phrases. */
export function looksLikeShopping(url: string, text: string): boolean {
  let host = ''
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    /* not a URL: judge the text alone */
  }
  if (SHOP_HOSTS.test(host) || CART.test(text)) return true
  const found = new Set((text.match(SHOP_PHRASES) ?? []).map((m) => m.toLowerCase().split(' ')[0]))
  return found.size >= 2
}

/** True when the offer itself sells physical products or runs a shop, so shopping pages are relevant. */
export const isProductOffer = (offer: string) =>
  /\b(e-?commerce|online (shop|store)|shop|store|retail|products?|goods|merch(andise)?|sell(s|ing)? [a-z-]+ (products?|goods|items)|subscription box|kits?|refills?|devices?|gadgets?|apparel|clothing|furniture|skincare|cosmetics)\b/i.test(offer)

/** Waits before each retry after a 429. Retry-After is honoured up to the same 8-second cap. */
export const RETRY_WAITS_MS = [1500, 4000] as const
const MAX_RETRY_WAIT_MS = 8000
const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Fetch with a timeout and a response size cap. Provider error bodies are never passed through.
 * A 429 is retried up to twice, after a short wait, before it reaches the founder.
 */
export async function guardedJson<T>(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  opts: { provider: string; timeoutMs?: number; maxChars?: number; sleep?: (ms: number) => Promise<void> },
): Promise<T> {
  const { provider, timeoutMs = 30_000, maxChars = 2_000_000, sleep = realSleep } = opts
  let res: Response
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    } catch (e) {
      if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new HttpError(504, `${provider} did not answer within ${Math.round(timeoutMs / 1000)} seconds. Try again.`)
      throw e
    }
    if (res.status !== 429 || attempt >= RETRY_WAITS_MS.length) break
    const after = Number(res.headers.get('retry-after'))
    await sleep(Math.min(MAX_RETRY_WAIT_MS, after > 0 ? after * 1000 : RETRY_WAITS_MS[attempt]))
  }
  if (!res.ok) {
    if (res.status === 401) throw new HttpError(502, `${provider} rejected the server API key. Check it on the server.`)
    if (res.status === 402) throw new HttpError(502, `${provider} has no credit left on this account.`)
    if (res.status === 429) throw new HttpError(429, `${provider} is busy (rate limit). Wait a minute and try again.`)
    throw new Error(`${provider} ${res.status}`)
  }
  const text = await res.text()
  if (text.length > maxChars) throw new HttpError(502, `${provider} returned more data than this app accepts.`)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new HttpError(502, `${provider} returned a response that is not JSON.`)
  }
}

/** Wrap untrusted page text so it cannot close the wrapper early. */
export const wrapUntrusted = (id: string, text: string) => `<<<SOURCE ${id}\n${text.replace(/<<<|>>>/g, '')}\nSOURCE ${id}>>>`
