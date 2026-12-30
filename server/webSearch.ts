const BRAVE_SEARCH_URL = 'https://api.search.brave.com/res/v1/web/search'
const MAX_RESPONSE_BYTES = 256_000

export type SearchConfig = { apiKey: string; redact?: readonly string[] }
export type SearchExcerpt = { id: string; title: string; url: string; excerpt: string; kind?: 'provider_finding' }

export function searchCredential(value: unknown) {
  const key = typeof value === 'string' ? value.trim() : ''
  if (key && (key.length > 4096 || !/^[!-~]+$/.test(key))) throw new Error('Enter a valid Brave Search API key without spaces.')
  return key
}

function cleanText(value: unknown, limit: number) {
  return typeof value === 'string' ? value.replace(/<\/?(?:strong|b|em|i|mark)>/gi, '')
    .replace(/&(?:amp|quot|apos|nbsp|lt|gt);/g, entity => ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ', '&lt;': '<', '&gt;': '>' })[entity] ?? '')
    .replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) : ''
}

function publicCitation(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return ''
  try {
    const url = new URL(value)
    // URLs are citations only. The server never follows URLs returned by search.
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      !url.hostname.includes('.') || /^(?:\d|localhost\.)/.test(url.hostname) || /\.(?:local|internal|localhost)$/.test(url.hostname)) return ''
    url.hash = ''
    return url.href
  } catch { return '' }
}

export function searchEvidence(hits: readonly { url: unknown; title: unknown; excerpt: unknown; kind?: SearchExcerpt['kind'] }[], redact: readonly string[] = []): SearchExcerpt[] {
  const protect = (text: string) => protectSearchText(text, { apiKey: '', redact })
  const evidence = new Map<string, SearchExcerpt>()
  for (const hit of hits) {
    const url = publicCitation(hit.url)
    const excerpt = protect(cleanText(hit.excerpt, 650))
    if (!url || protect(url) !== url || excerpt.length < 24 || evidence.has(url)) continue
    evidence.set(url, { id: `S${evidence.size + 1}`, url, title: protect(cleanText(hit.title, 160)) || new URL(url).hostname,
      excerpt, ...(hit.kind ? { kind: hit.kind } : {}) })
    if (evidence.size === 8) break
  }
  return [...evidence.values()]
}

export function researchSearchTopic(offer: string, region: string) {
  return { offer: cleanText(offer, 125), region: cleanText(region, 55) }
}

export function protectSearchText(value: string, config: SearchConfig): string {
  for (const secret of [config.apiKey, ...(config.redact ?? [])].filter(Boolean)) value = value.split(secret).join('[REDACTED]')
  return value
}

async function braveSearch(config: SearchConfig, query: string, signal?: AbortSignal): Promise<Omit<SearchExcerpt, 'id'>[]> {
  const timeout = AbortSignal.timeout(9_000)
  let response: Response
  try {
    response = await fetch(BRAVE_SEARCH_URL, {
      method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Subscription-Token': config.apiKey },
      body: JSON.stringify({ q: protectSearchText(query, config).slice(0, 260), count: 5, safesearch: 'moderate' }),
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new Error('Could not reach Brave Search.')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new Error(`Brave Search returned HTTP ${response.status}.`)
  }
  const reader = response.body?.getReader()
  if (!reader) return []
  const decoder = new TextDecoder()
  let raw = '', size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_RESPONSE_BYTES) throw new Error('Brave Search response exceeded the size limit.')
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  const results = JSON.parse(raw)?.web?.results
  if (!Array.isArray(results)) return []
  return results.slice(0, 5).flatMap(result => {
    const url = publicCitation(result?.url)
    if (!url || protectSearchText(url, config) !== url) return []
    const excerpt = protectSearchText(cleanText(result?.description, 650), config)
    if (excerpt.length < 24) return []
    return [{ url, title: protectSearchText(cleanText(result?.title, 160), config) || new URL(url).hostname, excerpt }]
  })
}

export async function retrieveResearchExcerpts(config: SearchConfig, offer: string, region: string, signal?: AbortSignal) {
  // Limit search disclosure to the offer and region; never send the full brief or chat history.
  const { offer: topic, region: market } = researchSearchTopic(offer, region)
  const queries = [
    `${topic} ${market} market demand alternatives customer adoption`,
    `${topic} ${market} companies acquisition closure operating status`,
  ]
  const results = await Promise.allSettled(queries.map(query => braveSearch(config, query, signal)))
  if (signal?.aborted) throw (signal.reason ?? new Error('Search cancelled.'))
  const seen = new Set<string>()
  const excerpts: SearchExcerpt[] = []
  for (const result of results) {
    if (result.status !== 'fulfilled') continue
    for (const hit of result.value) {
      if (seen.has(hit.url) || excerpts.length >= 8) continue
      seen.add(hit.url)
      excerpts.push({ ...hit, id: `S${excerpts.length + 1}` })
    }
  }
  return excerpts
}

export async function testWebSearch(apiKey: string, signal?: AbortSignal) {
  if (!apiKey) throw new Error('Enter a Brave Search API key first.')
  const sources = await braveSearch({ apiKey }, 'public market research business statistics', signal)
  if (!sources.length) throw new Error('Brave Search returned no usable excerpts.')
  return { ok: true, count: sources.length }
}

export function matchedExcerpt(sources: readonly SearchExcerpt[], id: unknown, quote: unknown) {
  if (typeof id !== 'string' || typeof quote !== 'string') return undefined
  const excerpt = sources.find(item => item.id === id)
  const normalized = quote.trim().replace(/\s+/g, ' ')
  return excerpt && normalized.length >= 24 && normalized.length <= 650 && excerpt.excerpt.includes(normalized)
    ? { ...excerpt, quote: normalized } : undefined
}