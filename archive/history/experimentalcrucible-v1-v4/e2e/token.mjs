import { openExample } from './helpers.mjs'
// Browser test for the API access token field. /api/* is routed in the browser: status says a token
// is required, and /api/evidence returns 401 unless the right Bearer header is sent.
// Usage: node e2e/token.mjs   (dev server must be running on :4740)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/e2e'
mkdirSync(OUT, { recursive: true })
const exe =
  process.env.CHROME_PATH ??
  ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)
const TOKEN = 'test-token-123'

const results = []
async function step(name, fn) {
  try {
    const note = await fn()
    results.push(true)
    console.log(`PASS  ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push(false)
    console.log(`FAIL  ${name}  ${String(e?.message ?? e).split('\n')[0]}`)
    await page.screenshot({ path: `${OUT}/token-fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch({ executablePath: exe, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const seenAuth = []
await page.route('**/api/status', (r) =>
  r.fulfill({ json: { ai: true, firecrawl: true, tokenRequired: true, aiCallCap: 100, guideCap: 20 } }),
)
// The automatic AI review on load also needs the token; refuse it like the real server would.
await page.route('**/api/ai-assist', (r) => r.fulfill({ status: 401, json: { error: 'Missing or invalid API token.' } }))
await page.route('**/api/evidence', (r) => {
  const auth = r.request().headers()['authorization'] ?? ''
  seenAuth.push(auth)
  if (auth !== `Bearer ${TOKEN}`) return r.fulfill({ status: 401, json: { error: 'Missing or invalid API token.' } })
  return r.fulfill({ json: { searchedAt: '2026-12-05T04:00:00.000Z', queries: ['q'], readPages: false, dropped: 0, facts: [], filtered: { restricted: 0, offTopic: 0, injection: 0 } } })
})

await page.goto(URL_)
await page.evaluate(() => sessionStorage.clear())
await page.reload()
await openExample(page, 30_000)

const advanced = page.locator('summary', { hasText: 'Run settings' })
const field = page.getByLabel('API access token')

await step('Without a token, a protected call says where to enter it', async () => {
  await page.locator('details[aria-label="Check the market"]').evaluateAll((ds) => ds.forEach((d) => { d.open = true }))
  await page.getByRole('button', { name: /Find market evidence/ }).click()
  await page.getByText(/needs an API access token\. Enter it under Run settings/).waitFor({ timeout: 10_000 })
  assert(seenAuth.at(-1) === '', `unexpected header: ${seenAuth.at(-1)}`)
})

await step('Advanced shows the token field when the server requires one', async () => {
  await advanced.click()
  await field.waitFor({ timeout: 5000 })
  assert((await field.getAttribute('type')) === 'password', 'token field is not masked')
})

await step('Saved token is sent as a Bearer header and kept for this tab only', async () => {
  await field.fill(TOKEN)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  assert((await field.inputValue()) === '', 'field not cleared after save')
  assert((await page.evaluate(() => sessionStorage.getItem('cruciblefish.apiToken'))) === TOKEN, 'token not in sessionStorage')
  assert((await page.evaluate(() => localStorage.getItem('cruciblefish.apiToken'))) === null, 'token leaked to localStorage')
  await page.locator('details[aria-label="Check the market"]').evaluateAll((ds) => ds.forEach((d) => { d.open = true }))
  await page.getByRole('button', { name: /Find market evidence|Search again/ }).first().click()
  await page.waitForFunction(() => true)
  await page.waitForTimeout(500)
  assert(seenAuth.at(-1) === `Bearer ${TOKEN}`, `header was "${seenAuth.at(-1)}"`)
  assert(!(await page.getByText(/needs an API access token/).count()), '401 message still shown')
})

await step('Clear removes the token', async () => {
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  assert((await page.evaluate(() => sessionStorage.getItem('cruciblefish.apiToken'))) === null, 'token still stored')
})

await browser.close()
const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} token flows passed`)
process.exit(passed === results.length ? 0 : 1)
