import { openExample } from '../helpers.mjs'
// Browser check: HomeSwarm through Baseline, AI-Assisted and Customer Data in the real app, with
// a Customer Data upload made from synthetic Stripe and usage logs by the same conversion the
// accuracy tests use. Checks the app shows the same numbers the engine computes, and that each
// mode's AI comparison and upload summary read correctly. Uses 4 OpenAI calls (one AI review).
// Usage: npm run dev, then node e2e/accuracy/ui-modes.mjs
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/accuracy'
mkdirSync(OUT, { recursive: true })

// Load the TypeScript helpers through Vite so this script uses the same code as the tests.
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { generateLogs, toStatusRows, toCsv, EXPORT_DAY } = await vite.ssrLoadModule('/e2e/accuracy/synthetic-logs.ts')
const { IDEAS, WORLDS } = await vite.ssrLoadModule('/e2e/accuracy/ideas.ts')
const { runEnsemble } = await vite.ssrLoadModule('/src/engine/simulate.ts')
const { reduceCustomerFile } = await vite.ssrLoadModule('/src/engine/privacy.ts')
const { defaultSensitivity } = await vite.ssrLoadModule('/src/engine/drivers.ts')
const { BASE_SEED, simMarket } = await vite.ssrLoadModule('/src/engine/market.ts')

const idea = IDEAS[0]
const logs = generateLogs(WORLDS[1], 300, 1017, idea.features)
const conv = toStatusRows(logs, EXPORT_DAY)
const csvPath = `${OUT}/homeswarm-stripe-export.csv`
writeFileSync(csvPath, toCsv(conv.rows))
const cfg = (over) => ({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: simMarket(idea.market), ...over })
const expected = {
  baseline: runEnsemble(cfg({})),
  customer: runEnsemble(cfg({ mode: 'customer_data', priors: reduceCustomerFile(toCsv(conv.rows), 'c.csv').priors })),
}
await vite.close()

const exe = ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)
const browser = await chromium.launch({ executablePath: exe, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []
page.on('console', (m) => m.type() === 'error' && !/favicon|DevTools|429/.test(m.text()) && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))
page.on('dialog', (d) => d.accept())

const results = []
let failed = 0
const step = async (name, fn) => {
  try {
    const note = await fn()
    results.push({ name, ok: true, note })
    console.log(`PASS ${name}${note ? ` · ${note}` : ''}`)
  } catch (e) {
    failed++
    results.push({ name, ok: false, note: e.message })
    console.log(`FAIL ${name} · ${e.message}`)
    await page.screenshot({ path: `${OUT}/fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
const pct = (x) => `${(x * 100).toFixed(1)}%`
const p50 = async () => (await page.locator('main').first().innerText()).match(/P50 active\s+([\d.]+%)/)?.[1]
const action = async () => (await page.getByText(/^Next step: /).first().innerText()).replace('Next step: ', '')
const idle = () => page.getByRole('button', { name: 'Run', exact: true }).waitFor({ timeout: 180_000 })
const run = async () => {
  await page.getByRole('tab', { name: 'Idea & Data' }).click()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await page.waitForTimeout(500)
  await idle()
  await page.getByText(/Running \d+%/).waitFor({ state: 'detached', timeout: 60_000 }).catch(() => {})
  await page.waitForTimeout(600)
}
const mode = async (name) => { await page.locator('details', { has: page.locator('summary', { hasText: 'Advanced' }) }).first().evaluate((d) => { d.open = true }); await page.getByRole('radiogroup', { name: 'Run mode' }).getByRole('radio', { name }).click() }
const radio = (group, name) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true }).click()

await page.goto(URL_)
await page.evaluate(() => localStorage.clear())
await page.reload()
await openExample(page, 60_000)
await idle()

await step('Enter HomeSwarm with its market inputs', async () => {
  await page.getByRole('tab', { name: 'Idea & Data' }).click()
  await page.getByRole('button', { name: 'New idea' }).first().click()
  await page.locator('#ideaName').waitFor()
  for (const k of ['ideaName', 'targetUsers', 'coreOffer', 'currentWorkaround', 'region']) await page.locator(`#${k}`).fill(idea.brief[k])
  await radio('Who pays', 'Consumer')
  await radio('How often the problem comes up', 'Weekly')
  const price = page.getByLabel('Price (USD)', { exact: true })
  await price.fill('300')
  await price.blur()
  await page.locator('details', { has: page.locator('summary', { hasText: 'Advanced' }) }).first().evaluate((d) => { d.open = true })
  const spend = page.getByLabel('They pay today / month (USD, optional)')
  await spend.fill('300')
  await spend.blur()
  const trust = page.getByRole('checkbox', { name: 'Home access' })
  if (!(await trust.isChecked())) await trust.check()
})

await step('Baseline shows the engine result', async () => {
  await mode('Baseline')
  await run()
  const shown = await p50()
  const want = pct(expected.baseline.final.p50)
  assert(shown === want, `app shows ${shown}, engine gives ${want}`)
  assert((await action()) === expected.baseline.verdict.action, `action ${await action()} vs ${expected.baseline.verdict.action}`)
  await page.screenshot({ path: `${OUT}/1-baseline.png` })
  return `${shown}, ${await action()}`
})

await step('AI-Assisted keeps the rules result and shows the AI what-if beside it', async () => {
  await mode('AI-Assisted')
  const res = page.waitForResponse('**/api/ai-assist', { timeout: 180_000 })
  await run()
  const r = await res
  assert(r.status() === 200, `ai-assist HTTP ${r.status()}`)
  // The AI never sets the result: the number and action equal the Baseline run.
  assert((await p50()) === pct(expected.baseline.final.p50), `AI-Assisted P50 ${await p50()} differs from Baseline ${pct(expected.baseline.final.p50)}`)
  assert((await action()) === expected.baseline.verdict.action, `AI-Assisted action ${await action()} differs from Baseline`)
  const t = await page.locator('main').first().innerText()
  const m = t.match(/If the AI is right\s+([\d.]+%)\s*\(AI ([+−-][\d.]+ pts)\)/)
  assert(m, 'no "If the AI is right x% (AI ±y pts)" line')
  await page.screenshot({ path: `${OUT}/2-ai.png` })
  return `${await p50()}, ${await action()}, if the AI is right ${m[1]}, AI ${m[2]}`
})

await step('Customer Data upload from Stripe and usage logs: PII removed, counts shown', async () => {
  await mode('Customer Data')
  await page.getByRole('tab', { name: 'Idea & Data' }).click()
  await page.locator('details', { has: page.locator('summary', { hasText: 'Advanced' }) }).evaluate((d) => { d.open = true })
  await page.locator('input[type=file][aria-label="Customer data file"]').setInputFiles(csvPath)
  await page.getByText(/PII stripped/).waitFor({ timeout: 5000 })
  const card = page.locator('section').filter({ has: page.getByText('Customer data', { exact: true }) }).last()
  const t = (await card.innerText()).replace(/\s+/g, ' ')
  assert(/email/.test(t) && /notes/.test(t), 'email and notes not listed as removed')
  assert(new RegExp(`${conv.rows.length}`).test(t), `row count ${conv.rows.length} not shown`)
  await card.screenshot({ path: `${OUT}/3-upload.png` })
  return t.slice(0, 200)
})

await step('Customer Data shows the engine result', async () => {
  await run()
  const shown = await p50()
  const want = pct(expected.customer.final.p50)
  assert(shown === want, `app shows ${shown}, engine gives ${want}`)
  assert((await action()) === expected.customer.verdict.action, `action ${await action()} vs ${expected.customer.verdict.action}`)
  await page.screenshot({ path: `${OUT}/4-customer.png` })
  return `${shown}, ${await action()}`
})

await step('No browser console errors', async () => {
  assert(errors.length === 0, errors.slice(0, 3).join(' | '))
})

await browser.close()
mkdirSync('e2e/results', { recursive: true })
writeFileSync('e2e/results/ui-modes.json', JSON.stringify({ ranAt: new Date().toISOString(), rows: conv.rows.length, cleaned: conv.cleaned, results }, null, 2) + '\n')
console.log(`\n${results.length - failed} of ${results.length} steps passed`)
process.exit(failed ? 1 : 0)
