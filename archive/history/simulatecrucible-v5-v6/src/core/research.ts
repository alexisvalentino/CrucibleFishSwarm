import { randomUUID } from 'node:crypto'
import { load } from 'cheerio'

const MAX_BYTES = 12 * 1024 * 1024
const MAX_TEXT = 180_000
type Retrieval = { retrievalId: string; url: string; title: string; retrievedAt: string; extractedText: string; publishedAt?: string }
const retrieved = new Map<string, Retrieval>()
const day = () => new Date().toISOString().slice(0, 10)
const plain = (s: string) => s.replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

function webAddress(input: string) {
  const url = new URL(input)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      /^(localhost|127\.|0\.|\[|10\.|192\.168\.|169\.254\.)/i.test(url.hostname) || url.hostname.endsWith('.local'))
    throw new Error('Use a public HTTP or HTTPS source URL.')
  url.hash = ''
  return url
}

/** Search results are leads. Read the source before using a figure or quotation. */
export async function searchResearch(query: string, provider: 'auto' | 'web' | 'scholarly' = 'auto', count = 8) {
  const key = process.env.BRAVE_SEARCH_API_KEY
  const useWeb = provider === 'web' || (provider === 'auto' && !!key)
  if (useWeb) {
    if (!key) throw new Error('Web search needs BRAVE_SEARCH_API_KEY in the app runtime. Use available Harness browsing or scholarly search without it.')
    const url = new URL('https://api.search.brave.com/res/v1/web/search')
    url.searchParams.set('q', query); url.searchParams.set('count', String(Math.min(20, count)))
    const response = await fetch(url, { headers: { 'X-Subscription-Token': key, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error('Web search failed with status ' + response.status + '.')
    const data = await response.json() as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } }
    return { provider: 'Brave Web Search', scope: 'web', checkedAt: day(),
      results: (data.web?.results ?? []).map(r => ({ title: r.title ?? '', url: r.url ?? '', snippet: r.description ?? '' })),
      note: 'Search snippets are leads. Read the original source for figures and context.' }
  }
  const url = new URL('https://api.crossref.org/works')
  url.searchParams.set('query.bibliographic', query); url.searchParams.set('rows', String(Math.min(20, count)))
  url.searchParams.set('select', 'title,DOI,URL,published,container-title,abstract')
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error('Scholarly search failed with status ' + response.status + '.')
  const data = await response.json() as { message?: { items?: Array<{ title?: string[]; DOI?: string; URL?: string; published?: { 'date-parts'?: number[][] }; 'container-title'?: string[]; abstract?: string }> } }
  return { provider: 'Crossref', scope: 'scholarly metadata', checkedAt: day(),
    results: (data.message?.items ?? []).map(r => ({ title: r.title?.[0] ?? '', url: r.URL ?? (r.DOI ? 'https://doi.org/' + r.DOI : ''),
      doi: r.DOI, year: r.published?.['date-parts']?.[0]?.[0], publication: r['container-title']?.[0],
      snippet: r.abstract ? load(r.abstract).text() : '' })),
    note: 'Crossref covers scholarly metadata. Abstracts and search results may be incomplete. Use web search for general sources.' }
}

async function readBytes(response: Response) {
  if (Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('Source exceeds the 12 MB reading limit.')
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Source has no readable body.')
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error('Source exceeds the 12 MB reading limit.') }
    chunks.push(value)
  }
  return Buffer.concat(chunks, size)
}

export function extractHtml(html: string) {
  const $ = load(html)
  const title = plain($('meta[property="og:title"]').attr('content') ?? $('title').first().text())
  const rawDate = $('meta[property="article:published_time"]').attr('content') ?? $('meta[name="date"]').attr('content')
  const publishedAt = rawDate?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]
  $('script,style,noscript,nav,footer,header').remove()
  const content = $('main').length ? $('main').first() : $('article').length ? $('article').first() : $('body')
  content.find('td,th').append(' | ')
  content.find('p,div,section,article,h1,h2,h3,h4,li,tr,br').append('\n')
  return { title, publishedAt, text: plain(content.text()) }
}

/** Read the actual page or PDF and retain a receipt for the evidence review. */
export async function readResearch(input: string) {
  let url = webAddress(input), response: Response | undefined
  for (let i = 0; i <= 5; i++) {
    response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(25000),
      headers: { Accept: 'text/html,application/pdf,application/json,text/plain;q=0.9,*/*;q=0.5' } })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location || i === 5) throw new Error('Source redirect could not be followed.')
      url = webAddress(new URL(location, url).href)
      continue
    }
    break
  }
  if (!response?.ok) throw new Error('Source could not be read. HTTP status ' + (response?.status ?? 'unknown') + '.')
  const bytes = await readBytes(response)
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  let title = url.hostname, text = '', publishedAt: string | undefined, format = 'text', pagesRead: number | undefined, totalPages: number | undefined
  if (contentType.includes('application/pdf') || bytes.subarray(0, 5).toString() === '%PDF-') {
    format = 'pdf'
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const loading = getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: true })
    const pdf = await loading.promise
    totalPages = pdf.numPages
    const pages: string[] = []
    try {
      const metadata = await pdf.getMetadata().catch(() => null)
      const pdfTitle = metadata?.info && 'Title' in metadata.info ? metadata.info.Title : undefined
      if (typeof pdfTitle === 'string' && pdfTitle.trim()) title = pdfTitle.trim()
      for (let page = 1; page <= Math.min(totalPages, 80); page++) {
        const content = await (await pdf.getPage(page)).getTextContent()
        const line = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('')
        pages.push('[Page ' + page + ']\n' + plain(line))
        if (pages.join('\n\n').length >= MAX_TEXT) break
      }
      pagesRead = pages.length
      text = pages.join('\n\n')
    } finally { await loading.destroy() }
  } else if (contentType.includes('html') || /^\s*<!doctype html|^\s*<html/i.test(bytes.toString('utf8', 0, 100))) {
    format = 'html'
    const parsed = extractHtml(bytes.toString('utf8'))
    title = parsed.title || title; publishedAt = parsed.publishedAt; text = parsed.text
  } else if (contentType.includes('json')) {
    format = 'json'
    text = JSON.stringify(JSON.parse(bytes.toString('utf8')), null, 2)
  } else if (contentType.startsWith('text/')) text = plain(bytes.toString('utf8'))
  else throw new Error('This source format is not supported. Use HTML, PDF, JSON or plain text.')
  if (!text.trim()) throw new Error('No readable text was found. Scanned PDFs may need a separate text extraction.')
  const truncated = text.length > MAX_TEXT || (totalPages !== undefined && pagesRead !== undefined && pagesRead < totalPages)
  const receipt: Retrieval = { retrievalId: randomUUID(), url: url.href, title: title.slice(0, 500), retrievedAt: day(), extractedText: text.slice(0, MAX_TEXT), ...(publishedAt ? { publishedAt } : {}) }
  if (retrieved.size >= 30) retrieved.delete(retrieved.keys().next().value!)
  retrieved.set(receipt.retrievalId, receipt)
  return { ...receipt, format, publishedAt, pagesRead, totalPages, truncated,
    note: 'Check the original table layout and definitions. PDF text may lose column alignment. Scans require separate extraction.' }
}

export function matchesRetrieval(source: Retrieval) {
  const receipt = retrieved.get(source.retrievalId)
  return !!receipt && receipt.url === source.url && receipt.title === source.title &&
    receipt.retrievedAt === source.retrievedAt && receipt.publishedAt === source.publishedAt && receipt.extractedText === source.extractedText
}

export function getRetrieval(id: string) {
  const receipt = retrieved.get(id)
  if (!receipt) throw new Error('Read the source again to obtain a current retrieval receipt.')
  return receipt
}

/** Fetch a country time series with the indicator's definition and units. */
export async function countryIndicator(country: string, indicator: string, from: number, to: number) {
  const bankJson = async (url: string | URL): Promise<unknown | null> => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
      return response.ok ? await response.json() : null
    } catch { return null }
  }
  const countryUrl = new URL('https://api.worldbank.org/v2/country/' + country.toUpperCase())
  countryUrl.searchParams.set('format', 'json')
  const countryData = await bankJson(countryUrl) as [unknown, Array<{ id?: string; name?: string }> | null] | null
  const countryInfo = countryData?.[1]?.[0]
  if (!countryInfo?.id) throw new Error('No matching World Bank country was returned.')
  const seriesUrl = new URL('https://api.worldbank.org/v2/country/' + countryInfo.id + '/indicator/' + indicator)
  seriesUrl.searchParams.set('format', 'json')
  seriesUrl.searchParams.set('date', from + ':' + to)
  seriesUrl.searchParams.set('per_page', '100')
  const metadataUrl = new URL('https://api.worldbank.org/v2/indicator/' + indicator)
  metadataUrl.searchParams.set('format', 'json')
  let seriesAddress = seriesUrl.href.replace('%3A', ':')
  type Observation = { date: string; value: number | null; unit?: string; obs_status?: string; country?: { value?: string } }
  type Metadata = { id?: string; name?: string; unit?: string; sourceNote?: string; sourceOrganization?: string; source?: { value?: string } }
  const [first, metadata] = await Promise.all([bankJson(seriesAddress), bankJson(metadataUrl)])
  let series = first as [{ pages?: number }, Observation[] | null] | null
  if (!Array.isArray(series?.[1])) {
    seriesUrl.searchParams.delete('date')
    seriesAddress = seriesUrl.href
    series = await bankJson(seriesAddress) as typeof series
  }
  const info = (metadata as [unknown, Metadata[] | null] | null)?.[1]?.[0]
  if (!info || !Array.isArray(series?.[1])) throw new Error('World Bank indicator data could not be read. Try again or use the source directly.')
  return { country: countryInfo.name ?? country, countryCode: countryInfo.id, indicator, checkedAt: day(), sourceUrl: seriesAddress, metadataUrl: metadataUrl.href,
    definition: info, observations: series[1].filter(o => Number(o.date) >= from && Number(o.date) <= to).map(o => ({ year: o.date, value: o.value, unit: o.unit || info.unit || null,
      country: o.country?.value, status: o.obs_status || null })),
    note: 'National indicators describe the source population. Missing values are null. Check definitions and local coverage before applying them to customer profiles.' }
}
