import { config } from './config.js'
import { findSystemBrowserPath, isPrivateOrBlockedHost, resolvesToBlockedIp } from './websiteInspector.js'
import type { SearchExcerpt } from './webSearch.js'

const MAX_RESULTS = 4
const MAX_EXCERPT = 650
const SEARCH_HOSTS = new Set(['www.google.com', 'www.bing.com', 'html.duckduckgo.com'])

function clean(value: unknown, limit: number) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : ''
}

function publicUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return undefined
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || isPrivateOrBlockedHost(url.hostname)) return undefined
    url.hash = ''
    return url.href
  } catch { return undefined }
}

export function parseBrowserSearchResults(items: readonly { href: unknown; title: unknown; text: unknown }[], blocked = new Set<string>()) {
  const out: Array<{ url: string; title: string; excerpt: string }> = []
  const seen = new Set<string>()
  for (const item of items) {
    const url = publicUrl(item.href)
    const title = clean(item.title, 160)
    const excerpt = clean(item.text, MAX_EXCERPT)
    if (!url || blocked.has(new URL(url).hostname) || seen.has(url) || !title || excerpt.length < 24) continue
    seen.add(url)
    out.push({ url, title, excerpt })
    if (out.length >= MAX_RESULTS) break
  }
  return out
}

function searchUrl(query: string) {
  return `https://www.google.com/search?igu=1&num=8&q=${encodeURIComponent(query.slice(0, 260))}`
}

export async function retrieveBrowserResearch(offer: string, region: string, signal?: AbortSignal): Promise<{ sources: SearchExcerpt[]; tokens: number }> {
  const executablePath = findSystemBrowserPath()
  if (!executablePath) throw new Error('No supported Chromium browser is installed for the managed browser harness.')
  const playwright = await import('playwright-core')
  const browser = await playwright.chromium.launch({
    executablePath,
    headless: true,
    chromiumSandbox: !config.websiteInspector.noSandbox,
    args: ['--disable-dev-shm-usage', ...(config.websiteInspector.noSandbox ? ['--no-sandbox'] : [])],
  })
  const context = await browser.newContext({ serviceWorkers: 'block', javaScriptEnabled: true })
  const timeout = AbortSignal.timeout(Math.min(config.websiteInspector.browserTimeoutMs * 2, 45_000))
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const results: SearchExcerpt[] = []
  const seen = new Set<string>()
  const topic = clean(offer, 125)
  const market = clean(region, 55)
  const queries = [
    `${topic} ${market} market demand alternatives customer adoption`,
    `${topic} ${market} companies acquisition closure operating status`,
  ]
  try {
    for (const query of queries) {
      combined.throwIfAborted()
      const search = await context.newPage()
      await search.goto(searchUrl(query), { waitUntil: 'domcontentloaded', timeout: 15_000 })
      const host = new URL(search.url()).hostname
      if (!SEARCH_HOSTS.has(host)) throw new Error('The browser search redirected to an unsupported host.')
      const links = await search.locator('a').evaluateAll(anchors => anchors.map(anchor => ({
        href: anchor.getAttribute('href') ?? '',
        title: anchor.textContent ?? '',
        text: anchor.parentElement?.textContent ?? anchor.textContent ?? '',
      })))
      await search.close().catch(() => {})
      const candidates = parseBrowserSearchResults(links)
      for (const candidate of candidates) {
        if (results.length >= 8 || seen.has(candidate.url)) continue
        if (await resolvesToBlockedIp(new URL(candidate.url).hostname)) continue
        const page = await context.newPage()
        try {
          await page.goto(candidate.url, { waitUntil: 'domcontentloaded', timeout: 12_000 })
          const finalUrl = publicUrl(page.url())
          if (!finalUrl || await resolvesToBlockedIp(new URL(finalUrl).hostname)) continue
          const text = clean(await page.locator('body').innerText({ timeout: 5_000 }).catch(() => ''), MAX_EXCERPT)
          if (text.length < 24 || seen.has(finalUrl)) continue
          seen.add(finalUrl)
          results.push({ id: `S${results.length + 1}`, title: candidate.title, url: finalUrl, excerpt: text })
        } finally {
          await page.close().catch(() => {})
        }
      }
    }
    return { sources: results.slice(0, 8), tokens: Math.ceil(Buffer.byteLength(topic + market) / 3) }
  } finally {
    await context.close().catch(() => {})
    await browser.close().catch(() => {})
  }
}