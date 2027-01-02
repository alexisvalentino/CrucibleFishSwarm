import { openExample } from './helpers.mjs'
// Serves dist/ with the headers from vercel.json and checks the app runs with no CSP violations.
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { chromium } from 'playwright-core'

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'))
const headers = vercel.headers[0].headers
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' }
const root = join(process.cwd(), 'dist')
const server = createServer((req, res) => {
  for (const h of headers) res.setHeader(h.key, h.value)
  if (req.url.startsWith('/api/status')) {
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 }))
  }
  let p = normalize(join(root, decodeURIComponent(req.url.split('?')[0])))
  if (!p.startsWith(root) || !existsSync(p) || statSync(p).isDirectory()) p = join(root, 'index.html')
  res.setHeader('content-type', types[extname(p)] ?? 'application/octet-stream')
  res.end(readFileSync(p))
}).listen(4799)

const exe = ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA, 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync) ?? process.env.CHROME_PATH
const b = await chromium.launch({ executablePath: exe })
const page = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const problems = []
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
page.on('pageerror', (e) => problems.push(e.message))
await page.goto('http://localhost:4799')
await openExample(page, 30000)
// Exercise the worker, charts, fonts, the price check, the report and printing styles.
await page.getByRole('button', { name: 'Check 7 prices' }).click().catch(() => {})
await page.getByRole('tab', { name: 'Plan', exact: true }).click()
await page.getByRole('button', { name: 'Open report' }).click()
await page.getByText('Decision report').first().waitFor({ timeout: 10000 })
const fontsOk = await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].some((f) => f.status === 'loaded')))
await b.close()
server.close()
const csp = problems.filter((t) => /Content Security Policy|CSP|Refused to/i.test(t))
console.log(`fonts loaded: ${fontsOk}`)
console.log(`console errors: ${problems.length}, CSP violations: ${csp.length}`)
for (const t of problems) console.log('  ' + t.slice(0, 200))
process.exit(csp.length || problems.length || !fontsOk ? 1 : 0)
