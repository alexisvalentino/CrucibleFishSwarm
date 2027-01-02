import dns from 'node:dns/promises'
import fs from 'node:fs'
import path from 'node:path'
import { config } from './config.js'

export type WebsiteInspectionMode =
  | 'static'
  | 'static_plus_links'
  | 'browser_rendered'
  | 'browser_walk'

export interface WalkedActionObservation {
  label: string
  outcome: string
}

export interface WebsiteInspectionSnapshot {
  url: string
  title: string
  headings: string[]
  ctaLabels: string[]
  inputHints: string[]
  extractedText: string
  inspectionMode?: WebsiteInspectionMode
  metaDescription?: string
  pagesVisited?: string[]
  customerObservations?: string[]
  walkedActions?: WalkedActionObservation[]
  browserEscalationReason?: 'none' | 'thin_spa_shell' | 'user_requested_walk'
}

export interface InspectWebsiteOptions {
  /** Explicitly opt into a single quiet customer-eyes walkthrough clicking 2-3 safe core CTAs. */
  walkFlow?: boolean
  /** Override global config flag (used mainly by tests or per-request guards). */
  allowBrowser?: boolean
  /** Timeout for browser pass in ms. */
  browserTimeoutMs?: number
  /** Internal test hook ONLY — never expose to user input or HTTP endpoints. */
  allowLocalForTest?: boolean
}

const KEY_LINK_PATTERNS: Array<{ rx: RegExp; priority: number }> = [
  { rx: /^\/?(?:pricing|plans?|packages?|rates?|fees?)(?:[/?#]|$)/i, priority: 1 },
  { rx: /^\/?(?:features?|product|how-it-works|platform|solution)(?:[/?#]|$)/i, priority: 2 },
  { rx: /^\/?(?:demo|tour|examples?|faq)(?:[/?#]|$)/i, priority: 3 },
]

const SPA_SHELL_MARKERS = [
  /\bid=["'](?:root|app|__next|__nuxt|svelte)["']/i,
  /data-reactroot/i,
  /<script[^>]+type=["']module["']/i,
  /enable\s+javascript/i,
  /javascript\s+(?:is\s+)?required/i,
]

const TECH_NOISE_PATTERNS: RegExp[] = [
  /\b(?:react|next\.?js|vue|nuxt|svelte|angular|vite|webpack|tailwind(?:css)?|bootstrap|jquery|typescript|javascript|node\.?js|express|django|rails|wordpress|webflow|shopify\s+liquid)\b/gi,
  /\b(?:html5?|css3?|dom|shadow\s+dom|svg\s+path|hydration|ssr|csr|spa|graphql|rest\s+api|json\s+payload|endpoint|websocket|localstorage|sessionstorage|cookie\s+header|cors|xhr|fetch\s+failed)\b/gi,
  /\b(?:console\.(?:error|warn|log)|stack\s*trace|uncaught\s+(?:typeerror|referenceerror|syntaxerror)|status\s*code\s*\d{3}|http\s*[45]\d{2}|devtools|lighthouse|core\s+web\s+vitals)\b/gi,
]

function isBlockedIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  const c = Number(m[3])
  const d = Number(m[4])
  if (a > 255 || b > 255 || c > 255 || d > 255) return false
  if (a === 0) return true                          // 0.0.0.0/8 (unspecified)
  if (a === 10) return true                         // 10.0.0.0/8 (private)
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true                        // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true           // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true  // 172.16.0.0/12 (private)
  if (a === 192 && b === 168) return true           // 192.168.0.0/16 (private)
  if (a >= 224) return true                         // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved)
  return false
}

function extractMappedIpv4(host: string): string | null {
  // Dotted-decimal IPv6-mapped IPv4 (e.g. ::ffff:127.0.0.1 or 0:0:0:0:0:ffff:127.0.0.1)
  const decMatch = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host)
  if (decMatch) return decMatch[1]
  // Hex-normalized IPv6-mapped IPv4 (e.g. ::ffff:7f00:1, ::ffff:a9fe:a9fe, 0:0:0:0:0:ffff:7f00:0001)
  const hexMatch = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16)
    const lo = parseInt(hexMatch[2], 16)
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
  }
  return null
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/%.*$/, '')
    .replace(/\.+$/, '')
  if (!host) return true

  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    /^(?:0{1,4}:){7}0{0,3}[01]$/.test(host) ||
    /^(?:fc|fd|fe[89ab]|ff)[0-9a-f]{0,2}:/i.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true
  }

  if (isBlockedIpv4(host)) return true

  const mappedIpv4 = extractMappedIpv4(host)
  if (mappedIpv4 && isBlockedIpv4(mappedIpv4)) return true

  return false
}

export async function resolvesToBlockedIp(hostname: string, allowLocalForTest = false): Promise<boolean> {
  if (allowLocalForTest) return false
  if (isPrivateOrBlockedHost(hostname)) return true
  try {
    const addrs = await dns.lookup(hostname, { all: true })
    if (!addrs.length) return true
    return addrs.some((a) => isPrivateOrBlockedHost(a.address))
  } catch {
    return true
  }
}

/**
 * Strip framework, tech-stack, HTML/DOM, or developer-console terminology so reports
 * remain strictly "Customer-Eyes Only".
 */
export function sanitizeCustomerEyesText(raw: string): string {
  let out = raw.replace(/\s+/g, ' ').trim()
  for (const rx of TECH_NOISE_PATTERNS) {
    out = out.replace(rx, '').replace(/\s{2,}/g, ' ')
  }
  return out
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[,.;:\s-]+|[,.;:\s-]+$/g, '')
    .trim()
}

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n)
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : ' '
    })
}

function stripNonContentHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // Strip inline Base64 / data-URI payloads BEFORE any truncation so unclosed tags never leak Base64 into extractedText
    .replace(/\bdata:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[^"'\s)>]*)?,[A-Za-z0-9+/=%_-]{24,}/gi, ' ')
    .replace(/\b(?:src|href|poster|srcset)\s*=\s*["']\s*data:[^"']*["']/gi, ' ')
}

function stripTags(s: string): string {
  const withoutTags = s
    .replace(/\bdata:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[^"'\s)>]*)?,[A-Za-z0-9+/=%_-]{24,}/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    // Guard against any unclosed trailing HTML tag left by truncation
    .replace(/<[a-zA-Z][^>]*$/g, ' ')
  return decodeBasicEntities(withoutTags).replace(/\s+/g, ' ').trim()
}

function dedupePush(arr: string[], value: string, maxLen: number, minChars = 2, maxChars = 120): void {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (clean.length < minChars || clean.length > maxChars) return
  if (arr.length >= maxLen) return
  const key = clean.toLowerCase()
  if (!arr.some((x) => x.toLowerCase() === key)) arr.push(clean)
}

function extractMetaDescription(html: string): string {
  const patterns = [
    /<meta[^>]+(?:name|property)=["'](?:og:description|description)["'][^>]+content=["']([^"']{10,360})["']/i,
    /<meta[^>]+content=["']([^"']{10,360})["'][^>]+(?:name|property)=["'](?:og:description|description)["']/i,
  ]
  for (const rx of patterns) {
    const m = rx.exec(html)
    if (m?.[1]) return decodeBasicEntities(m[1]).replace(/\s+/g, ' ').trim()
  }
  return ''
}

function parseStaticHtmlPage(url: URL, rawHtml: string): {
  title: string
  metaDescription: string
  headings: string[]
  ctaLabels: string[]
  inputHints: string[]
  bodyText: string
  keyLinks: string[]
  hasSpaMarker: boolean
} {
  const boundedRaw = rawHtml.slice(0, 2_000_000)
  const metaDescription = extractMetaDescription(boundedRaw.slice(0, 120_000))
  const hasSpaMarker = SPA_SHELL_MARKERS.some((rx) => rx.test(boundedRaw.slice(0, 250_000)))

  const cleanHtml = stripNonContentHtml(boundedRaw).slice(0, 500_000)

  const title = stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(cleanHtml)?.[1] ?? url.hostname)
  const bodyInner = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(cleanHtml)?.[1] ?? cleanHtml
  const bodyText = stripTags(bodyInner).slice(0, 4000)

  const headings: string[] = []
  const hRx = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi
  let hm: RegExpExecArray | null
  while ((hm = hRx.exec(cleanHtml)) !== null && headings.length < 16) {
    dedupePush(headings, stripTags(hm[1]), 16, 3, 120)
  }

  const ctaLabels: string[] = []
  const ctaRx = /<(?:button|a)[^>]*>([\s\S]*?)<\/(?:button|a)>/gi
  let cm: RegExpExecArray | null
  while ((cm = ctaRx.exec(cleanHtml)) !== null && ctaLabels.length < 18) {
    dedupePush(ctaLabels, stripTags(cm[1]), 18, 2, 60)
  }

  const inputHints: string[] = []
  const inpRx = /<(?:input|textarea|select)[^>]+(?:placeholder|aria-label|name)=["']([^"']+)["']/gi
  let im: RegExpExecArray | null
  while ((im = inpRx.exec(cleanHtml)) !== null && inputHints.length < 12) {
    dedupePush(inputHints, im[1], 12, 2, 60)
  }

  // Discover up to 2 obvious same-origin key pages (/pricing, /features, /how-it-works, etc.)
  const scoredLinks: Array<{ href: string; priority: number }> = []
  const aHrefRx = /<a[^>]+href=["']([^"'#]+)["']/gi
  let lm: RegExpExecArray | null
  while ((lm = aHrefRx.exec(cleanHtml)) !== null) {
    const rawHref = lm[1].trim()
    if (!rawHref || /^(?:mailto:|tel:|javascript:)/i.test(rawHref)) continue
    try {
      const resolved = new URL(rawHref, url)
      if (resolved.origin !== url.origin) continue
      if (resolved.pathname === url.pathname || resolved.pathname === '/') continue
      const match = KEY_LINK_PATTERNS.find((p) => p.rx.test(resolved.pathname.replace(/^\/+/, '')))
      if (match) {
        const cleanHref = `${resolved.origin}${resolved.pathname}`
        if (!scoredLinks.some((x) => x.href === cleanHref)) {
          scoredLinks.push({ href: cleanHref, priority: match.priority })
        }
      }
    } catch {
      // ignore malformed href
    }
  }
  scoredLinks.sort((a, b) => a.priority - b.priority)
  const keyLinks = scoredLinks.slice(0, 2).map((x) => x.href)

  return { title, metaDescription, headings, ctaLabels, inputHints, bodyText, keyLinks, hasSpaMarker }
}

const MAX_HTML_BYTES = 2_000_000

async function fetchPublicHtml(
  urlStr: string,
  timeoutMs: number,
  allowLocalForTest = false,
): Promise<{ finalUrl: URL; html: string } | null> {
  let currentUrl: URL
  try {
    currentUrl = new URL(urlStr)
  } catch {
    return null
  }
  if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') return null
  if (await resolvesToBlockedIp(currentUrl.hostname, allowLocalForTest)) return null

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res: Response | null = null
  try {
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(currentUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'CrucibleFish-SurfaceInspector/2.0',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
      })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        res.body?.cancel().catch(() => {})
        if (!loc) return null
        const nextUrl = new URL(loc, currentUrl)
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') return null
        if (await resolvesToBlockedIp(nextUrl.hostname, allowLocalForTest)) return null
        currentUrl = nextUrl
        continue
      }
      break
    }

    if (!res || !res.ok) {
      res?.body?.cancel().catch(() => {})
      return null
    }
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      res.body?.cancel().catch(() => {})
      return null
    }
    const contentLength = Number(res.headers.get('content-length') ?? '0')
    if (Number.isFinite(contentLength) && contentLength > MAX_HTML_BYTES) {
      res.body?.cancel().catch(() => {})
      return null
    }

    if (!res.body) {
      const html = (await res.text()).slice(0, MAX_HTML_BYTES)
      return { finalUrl: currentUrl, html }
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: false })
    let html = ''
    let totalBytes = 0
    try {
      while (true) {
        if (controller.signal.aborted) {
          await reader.cancel().catch(() => {})
          return null
        }
        const { done, value } = await reader.read()
        if (done) break
        if (!value || value.byteLength === 0) continue
        const remaining = MAX_HTML_BYTES - totalBytes
        if (remaining <= 0) {
          await reader.cancel().catch(() => {})
          break
        }
        if (value.byteLength > remaining) {
          html += decoder.decode(value.subarray(0, remaining), { stream: false })
          totalBytes += remaining
          await reader.cancel().catch(() => {})
          break
        }
        totalBytes += value.byteLength
        html += decoder.decode(value, { stream: true })
      }
      html += decoder.decode()
    } finally {
      reader.releaseLock()
    }
    return { finalUrl: currentUrl, html }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function needsBrowserFallback(
  bodyText: string,
  headingsCount: number,
  hasSpaMarker: boolean,
): boolean {
  const len = bodyText.trim().length
  if (len < 300) return true
  if (len < 550 && (hasSpaMarker || headingsCount <= 1)) return true
  return false
}

export function findSystemBrowserPath(): string | null {
  const configured = config.websiteInspector.executablePath
  if (configured && fs.existsSync(configured)) return configured

  const candidates: string[] =
    process.platform === 'win32'
      ? [
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
          ]

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p
  }
  return null
}

function summarizeCustomerObservations(
  text: string,
  ctaLabels: string[],
  inputHints: string[],
  walkedActions: WalkedActionObservation[],
): string[] {
  const obs: string[] = []
  const lower = text.toLowerCase()
  const hasPriceSignal = /(?:[$₱€£₹]\s*\d|\b(?:usd|sgd|php|eur|gbp|inr)\s*\d|\b\d+\s*\/\s*(?:mo|month|yr|year)\b|\bfree\s+(?:tier|trial|plan)\b)/i.test(text)
  const mentionsPricing = /\b(pricing|plans?|packages?|cost|price|fee)\b/i.test(`${text} ${ctaLabels.join(' ')}`)
  if (!hasPriceSignal && mentionsPricing) {
    obs.push('Pricing details are referenced, but clear upfront prices were not immediately visible on the page.')
  } else if (!hasPriceSignal) {
    obs.push('No upfront price or free-tier terms are immediately visible to a first-time visitor.')
  }
  if (!/\b(reviews?|testimonials?|customers?|trusted\s+by|guarantee|refund|verified|case\s+study)\b/i.test(lower)) {
    obs.push('Limited customer proof (testimonials, reviews, or clear guarantees) appears on the initial view.')
  }
  if (inputHints.length > 0 && /email|phone|password|sign\s*up/i.test(inputHints.join(' '))) {
    obs.push('Visitors encounter an email, phone, or account sign-up form early in the experience.')
  }
  for (const w of walkedActions) {
    const cleanOutcome = sanitizeCustomerEyesText(w.outcome)
    if (cleanOutcome && /account|sign\s*in|login|waitlist|no\s+visible\s+change/i.test(cleanOutcome)) {
      obs.push(`When clicking "${w.label}": ${cleanOutcome}`)
    }
  }
  return obs.slice(0, 5)
}

interface ExtractedDomPayload {
  url: string
  title: string
  metaDescription: string
  headings: string[]
  ctaLabels: string[]
  inputHints: string[]
  visibleText: string
  hasLoginWall: boolean
  hasModalOrDialog: boolean
}

// Self-contained JS expression string avoids tsx/esbuild __name injection and DOM lib requirements.
const EXTRACT_DOM_SCRIPT = `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const isVisible = (el) => {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const dedupe = (arr, v, max, minLen, maxLen) => {
    const c = norm(v);
    if (c.length < minLen || c.length > maxLen || arr.length >= max) return;
    const low = c.toLowerCase();
    if (!arr.some((x) => x.toLowerCase() === low)) arr.push(c);
  };
  const metaEl = document.querySelector('meta[property="og:description"], meta[name="description"]');
  const metaDescription = metaEl ? norm(metaEl.getAttribute('content') || '') : '';
  const headings = [];
  for (const el of document.querySelectorAll('h1, h2, h3')) {
    if (isVisible(el)) dedupe(headings, el.textContent || '', 18, 3, 120);
  }
  const ctaLabels = [];
  for (const el of document.querySelectorAll('button, a, [role="button"]')) {
    if (isVisible(el)) dedupe(ctaLabels, el.textContent || el.getAttribute('aria-label') || '', 20, 2, 60);
  }
  const inputHints = [];
  for (const el of document.querySelectorAll('input, textarea, select')) {
    if (isVisible(el)) {
      const hint = el.getAttribute('placeholder') || el.getAttribute('aria-label') || el.getAttribute('name') || '';
      dedupe(inputHints, hint, 12, 2, 60);
    }
  }
  const visibleText = norm((document.body && document.body.innerText) || '').slice(0, 4500);
  const hasLoginWall = Boolean(document.querySelector('input[type="password"]')) && /sign\\s*in|log\\s*in|create\\s+(?:an\\s+)?account/i.test(visibleText);
  const hasModalOrDialog = Array.from(document.querySelectorAll('[role="dialog"], dialog[open]')).some(isVisible);
  return {
    url: window.location.href,
    title: norm(document.title || window.location.hostname),
    metaDescription,
    headings,
    ctaLabels,
    inputHints,
    visibleText,
    hasLoginWall,
    hasModalOrDialog,
  };
})()`

const LIST_SAFE_WALK_TARGETS_SCRIPT = `(() => {
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const unsafe = /\\b(log\\s*out|sign\\s*out|delete|remove|cancel|checkout|pay\\s+now|buy\\s+now|purchase|place\\s+order|submit\\s+payment|confirm\\s+order|unsubscribe)\\b/i;
  const prefer = [
    { rx: /\\b(pricing|plans?|packages?|rates?)\\b/i, p: 1 },
    { rx: /\\b(how\\s+it\\s+works|features?|tour|demo|try\\s+(?:it|demo|free)|calculator|estimate|preview)\\b/i, p: 2 },
    { rx: /\\b(get\\s+started|start|explore|learn\\s+more|faq|examples?|see\\s+how)\\b/i, p: 3 },
  ];
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (!st || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 20 && r.height >= 16;
  };
  const candidates = [];
  const seen = new Set();
  const els = document.querySelectorAll('button, a, [role="button"]');
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (!isVisible(el)) continue;
    const label = norm(el.textContent || el.getAttribute('aria-label') || '');
    if (label.length < 2 || label.length > 48) continue;
    if (unsafe.test(label)) continue;
    const tag = el.tagName.toLowerCase();
    const href = tag === 'a' ? (el.getAttribute('href') || '').trim() : '';
    if (/^(?:mailto:|tel:|javascript:)/i.test(href)) continue;
    if (href) {
      try {
        const targetUrl = new URL(href, window.location.href);
        if (targetUrl.origin !== window.location.origin) continue;
      } catch {
        continue;
      }
    }
    const match = prefer.find((x) => x.rx.test(label));
    if (!match) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ label, priority: match.p, index: i });
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates.slice(0, 3);
})()`

function clickElementByIndexScript(index: number): string {
  return `(() => {
    const els = document.querySelectorAll('button, a, [role="button"]');
    const el = els[${index}];
    if (!el) return false;
    el.click();
    return true;
  })()`
}

async function runBrowserCustomerEyesPass(
  urlStr: string,
  options: {
    walkFlow: boolean
    timeoutMs: number
    allowLocalForTest: boolean
    reason: 'thin_spa_shell' | 'user_requested_walk'
  },
): Promise<WebsiteInspectionSnapshot | null> {
  const executablePath = findSystemBrowserPath()
  if (!executablePath) return null

  let playwright: typeof import('playwright-core')
  try {
    playwright = await import('playwright-core')
  } catch {
    return null
  }

  let startUrl: URL
  try {
    startUrl = new URL(urlStr)
  } catch {
    return null
  }
  if (startUrl.protocol !== 'http:' && startUrl.protocol !== 'https:') return null
  if (await resolvesToBlockedIp(startUrl.hostname, options.allowLocalForTest)) return null

  const blockedHostCache = new Map<string, boolean>()
  const isHostBlockedCached = async (host: string): Promise<boolean> => {
    const k = host.toLowerCase()
    const cached = blockedHostCache.get(k)
    if (cached !== undefined) return cached
    const blocked = await resolvesToBlockedIp(k, options.allowLocalForTest)
    blockedHostCache.set(k, blocked)
    return blocked
  }

  let browser: import('playwright-core').Browser | null = null
  let context: import('playwright-core').BrowserContext | null = null
  try {
    const chromiumArgs = [
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
    ]
    browser = await playwright.chromium.launch({
      executablePath,
      headless: true,
      chromiumSandbox: !config.websiteInspector.noSandbox,
      args: chromiumArgs,
    })
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ignoreHTTPSErrors: false,
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(Math.min(options.timeoutMs, 12_000))

    // Strict SSRF + speed guard: block images/media/fonts and any private/non-http(s) request
    await page.route('**/*', async (route) => {
      const req = route.request()
      const resourceType = req.resourceType()
      if (resourceType === 'image' || resourceType === 'media' || resourceType === 'font') {
        await route.abort()
        return
      }
      const reqUrl = req.url()
      if (reqUrl === 'about:blank' || reqUrl.startsWith('data:')) {
        await route.continue()
        return
      }
      let parsed: URL
      try {
        parsed = new URL(reqUrl)
      } catch {
        await route.abort()
        return
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        await route.abort()
        return
      }
      if (await isHostBlockedCached(parsed.hostname)) {
        await route.abort()
        return
      }
      await route.continue()
    })

    await page.goto(startUrl.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: options.timeoutMs,
    })

    // Allow short client-side hydration for SPAs without stalling on endless polling/analytics
    const deadline = Date.now() + 3500
    while (Date.now() < deadline) {
      const textLen = (await page.evaluate('((document.body && document.body.innerText) || "").trim().length')) as number
      if (textLen >= 220) break
      await page.waitForTimeout(250)
    }
    await page.waitForTimeout(300)

    const initial = (await page.evaluate(EXTRACT_DOM_SCRIPT)) as ExtractedDomPayload
    const pagesVisited: string[] = [initial.url]
    const headings = [...initial.headings]
    const ctaLabels = [...initial.ctaLabels]
    const inputHints = [...initial.inputHints]
    let combinedText = initial.visibleText
    const walkedActions: WalkedActionObservation[] = []

    if (options.walkFlow) {
      const targets = (await page.evaluate(LIST_SAFE_WALK_TARGETS_SCRIPT)) as Array<{
        label: string
        priority: number
        index: number
      }>
      const origin = new URL(initial.url).origin

      for (const target of targets) {
        try {
          // Ensure we start each click check from the initial page if previous action navigated away
          if (page.url() !== initial.url) {
            await page.goto(initial.url, { waitUntil: 'domcontentloaded', timeout: 8000 })
            await page.waitForTimeout(450)
          }
          const beforeText = (await page.evaluate('((document.body && document.body.innerText) || "").replace(/\\s+/g, " ").trim()')) as string
          const beforeUrl = page.url()
          const clicked = (await page.evaluate(clickElementByIndexScript(target.index))) as boolean
          if (!clicked) continue

          await page.waitForTimeout(700)
          const after = (await page.evaluate(EXTRACT_DOM_SCRIPT)) as ExtractedDomPayload
          if (after.url !== beforeUrl && new URL(after.url).origin === origin) {
            dedupePush(pagesVisited, after.url, 6, 4, 240)
          }
          for (const h of after.headings) dedupePush(headings, h, 20, 3, 120)
          for (const c of after.ctaLabels) dedupePush(ctaLabels, c, 22, 2, 60)
          for (const inp of after.inputHints) dedupePush(inputHints, inp, 14, 2, 60)

          const newTextDiff = after.visibleText.length - beforeText.length
          const textChanged = after.visibleText !== beforeText
          let outcome = ''
          if (after.hasLoginWall && !initial.hasLoginWall) {
            outcome = 'Opened an account sign-in or sign-up wall before showing further details.'
          } else if (after.url !== beforeUrl) {
            const pathLabel = (() => {
              try { return new URL(after.url).pathname || '/' } catch { return 'another page' }
            })()
            const previewHeading = after.headings.find((h) => !initial.headings.includes(h)) || after.headings[0] || ''
            outcome = previewHeading
              ? `Opened ${pathLabel} showing "${sanitizeCustomerEyesText(previewHeading).slice(0, 80)}".`
              : `Navigated to ${pathLabel} with updated offer details.`
            if (after.visibleText && combinedText.length < 4800) {
              combinedText = `${combinedText} | [${target.label}] ${after.visibleText.slice(0, 900)}`.slice(0, 4800)
            }
          } else if (after.hasModalOrDialog && !initial.hasModalOrDialog) {
            outcome = 'Opened an interactive dialog or pop-up directly on the page.'
            if (after.visibleText && combinedText.length < 4800) {
              combinedText = `${combinedText} | [${target.label}] ${after.visibleText.slice(0, 600)}`.slice(0, 4800)
            }
          } else if (textChanged && Math.abs(newTextDiff) >= 20) {
            const newHead = after.headings.find((h) => !initial.headings.includes(h))
            outcome = newHead
              ? `Revealed new content: "${sanitizeCustomerEyesText(newHead).slice(0, 80)}".`
              : 'Updated the on-page content with additional details.'
            if (after.visibleText.length > beforeText.length && combinedText.length < 4800) {
              combinedText = `${combinedText} | [${target.label}] ${after.visibleText.slice(0, 600)}`.slice(0, 4800)
            }
          } else {
            outcome = 'Showed no visible change when clicked from a first-time visitor view.'
          }

          walkedActions.push({
            label: sanitizeCustomerEyesText(target.label).slice(0, 48),
            outcome: sanitizeCustomerEyesText(outcome).slice(0, 180),
          })
        } catch {
          // Skip transient click failure quietly
        }
      }
    }

    const cleanText = combinedText.replace(/\s+/g, ' ').trim().slice(0, 4500)
    const customerObservations = summarizeCustomerObservations(cleanText, ctaLabels, inputHints, walkedActions)

    return {
      url: initial.url,
      title: initial.title.replace(/\s+/g, ' ').trim() || startUrl.hostname,
      metaDescription: initial.metaDescription ? initial.metaDescription.replace(/\s+/g, ' ').trim() : undefined,
      headings: headings.slice(0, 18),
      ctaLabels: ctaLabels.slice(0, 20),
      inputHints: inputHints.slice(0, 12),
      extractedText: cleanText,
      inspectionMode: options.walkFlow ? 'browser_walk' : 'browser_rendered',
      pagesVisited,
      customerObservations,
      walkedActions: walkedActions.length > 0 ? walkedActions : undefined,
      browserEscalationReason: options.reason,
    }
  } catch {
    return null
  } finally {
    if (context) {
      await context.close().catch(() => {})
    }
    if (browser) {
      await browser.close().catch(() => {})
    }
  }
}

/**
 * Lightweight Hybrid Website Inspector (Customer-Eyes Only):
 * 1. Always starts with fast, zero-browser static HTML fetch (+ up to 2 obvious same-origin key links like /pricing & /features).
 * 2. Escalates to a single quiet headless Chromium pass ONLY when:
 *    - static fetch hits a thin JS-only app shell, OR
 *    - the user explicitly opts into a live flow walk (`walkFlow: true` / `/walk`).
 * 3. Strictly customer-facing: strips tech-stack, HTML/DOM, framework, and console-error noise.
 */
export async function inspectPublicWebsite(
  urlStr: string,
  options: InspectWebsiteOptions = {},
): Promise<WebsiteInspectionSnapshot | null> {
  const allowBrowser = options.allowBrowser ?? config.websiteInspector.hybridBrowserEnabled
  const browserTimeoutMs = options.browserTimeoutMs ?? config.websiteInspector.browserTimeoutMs
  const walkFlow = Boolean(options.walkFlow)
  const allowLocalForTest = Boolean(options.allowLocalForTest)

  // Tier 1: Fast static HTML fetch
  const rootRes = await fetchPublicHtml(urlStr, 8000, allowLocalForTest)
  if (!rootRes) return null

  const rootParsed = parseStaticHtmlPage(rootRes.finalUrl, rootRes.html)
  const isThinSpa = needsBrowserFallback(rootParsed.bodyText, rootParsed.headings.length, rootParsed.hasSpaMarker)

  // Tier 2: Escalate to single quiet headless browser pass only when needed or opted in
  if (allowBrowser && (walkFlow || isThinSpa)) {
    const reason = walkFlow ? 'user_requested_walk' : 'thin_spa_shell'
    const browserSnap = await runBrowserCustomerEyesPass(rootRes.finalUrl.toString(), {
      walkFlow,
      timeoutMs: browserTimeoutMs,
      allowLocalForTest,
      reason,
    })
    if (browserSnap && ((walkFlow && browserSnap.inspectionMode === 'browser_walk' && browserSnap.extractedText.trim()) || browserSnap.extractedText.length >= rootParsed.bodyText.length)) {
      return browserSnap
    }
  }

  // Tier 1 enrichment: follow up to 2 obvious same-origin pages (/pricing, /features) without launching a browser
  const pagesVisited: string[] = [rootRes.finalUrl.toString()]
  const headings = [...rootParsed.headings]
  const ctaLabels = [...rootParsed.ctaLabels]
  const inputHints = [...rootParsed.inputHints]
  let combinedText = rootParsed.bodyText
  let mode: WebsiteInspectionMode = 'static'

  if (rootParsed.keyLinks.length > 0 && !isThinSpa) {
    const subResults = await Promise.all(
      rootParsed.keyLinks.map((link) => fetchPublicHtml(link, 5000, allowLocalForTest)),
    )
    for (const sub of subResults) {
      if (!sub) continue
      const parsedSub = parseStaticHtmlPage(sub.finalUrl, sub.html)
      dedupePush(pagesVisited, sub.finalUrl.toString(), 4, 4, 240)
      for (const h of parsedSub.headings) dedupePush(headings, h, 18, 3, 120)
      for (const c of parsedSub.ctaLabels) dedupePush(ctaLabels, c, 20, 2, 60)
      for (const inp of parsedSub.inputHints) dedupePush(inputHints, inp, 12, 2, 60)
      const label = sub.finalUrl.pathname.replace(/^\/+/, '').slice(0, 24) || 'page'
      if (parsedSub.bodyText.length > 40 && combinedText.length < 4400) {
        combinedText = `${combinedText} | [${label}] ${parsedSub.bodyText.slice(0, 1200)}`.slice(0, 4400)
      }
      mode = 'static_plus_links'
    }
  }

  const cleanText = combinedText.replace(/\s+/g, ' ').trim().slice(0, 4400)
  const customerObservations = summarizeCustomerObservations(cleanText, ctaLabels, inputHints, [])

  return {
    url: rootRes.finalUrl.toString(),
    title: rootParsed.title.replace(/\s+/g, ' ').trim() || rootRes.finalUrl.hostname,
    metaDescription: rootParsed.metaDescription ? rootParsed.metaDescription.replace(/\s+/g, ' ').trim() : undefined,
    headings: headings.slice(0, 18),
    ctaLabels: ctaLabels.slice(0, 20),
    inputHints: inputHints.slice(0, 12),
    extractedText: cleanText,
    inspectionMode: mode,
    pagesVisited,
    customerObservations,
    browserEscalationReason: 'none',
  }
}

export async function safeFetchPublicWebsiteSnapshot(urlStr: string): Promise<WebsiteInspectionSnapshot | null> {
  return inspectPublicWebsite(urlStr, { walkFlow: false })
}

export async function safeFetchPublicUrlText(urlStr: string): Promise<string | null> {
  const snap = await safeFetchPublicWebsiteSnapshot(urlStr)
  return snap ? snap.extractedText : null
}
