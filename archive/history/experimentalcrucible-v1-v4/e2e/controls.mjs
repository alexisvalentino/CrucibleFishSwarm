import { openExample } from './helpers.mjs'
// Regression checks for the control-by-control audit: wiring, outputs and small UI fixes.
// Usage: node e2e/controls.mjs   (dev server must be running on :4740; no paid calls are made)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/e2e'
mkdirSync(OUT, { recursive: true })

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const base = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
  for (const dir of ['chromium-1255', 'chromium-1234']) {
    const p = join(base, dir, 'chrome-win64', 'chrome.exe')
    if (existsSync(p)) return p
  }
  return undefined
}

const results = []
const errors = []
async function step(name, fn) {
  try {
    const note = await fn()
    results.push(true)
    console.log(`PASS  ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push(false)
    console.log(`FAIL  ${name}  ${String(e?.message ?? e).split('\n')[0]}`)
    await page.screenshot({ path: `${OUT}/controls-fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch({ executablePath: chromePath(), headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await ctx.newPage()
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))
await page.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))

const run = page.getByRole('button', { name: /^Run$/ })
// A Run press opens the plan when the run finishes; go back to the inputs for the next step.
const afterRun = async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: 120_000 })
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
}
const idle = () => run.waitFor({ state: 'visible', timeout: 30_000 })
const readout = () => page.locator('main').first().innerText()
const chart = page.getByRole('region', { name: 'Adoption chart' })
const ticks = async (region) => (await page.getByRole('region', { name: region }).locator('text.recharts-cartesian-axis-tick-value').allTextContents()).map((t) => t.trim())
const yLabels = async () => (await ticks('Adoption chart')).filter((t) => t.endsWith('%'))
const xLabels = async (region) => (await ticks(region)).filter((t) => /^D\d\d$/.test(t))

await page.goto(URL_)
await openExample(page)
await idle()

// UI helpers: the right panel has Idea, Plan and Explore tabs; Customers, Assumptions and Ask sit under Explore.
const exploreTo = async (name) => {
  await page.getByRole('tab', { name: 'Explore', exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Explore section' }).getByRole('radio', { name: new RegExp(`^${name}`) }).click()
}
// The driver sliders are behind "Adjust rates" until one has been moved.
const showRates = async () => {
  const b = page.getByRole('button', { name: 'Adjust rates' })
  if (await b.count()) await b.first().click()
}
// The simulated middle case, from the readout: "about 18 in 100 still using it on day 30".
const simPct = (t) => { const m = t.match(/about\s+(\d+)\s+in 100\s+still using/); return m ? `${m[1]}%` : undefined }

await step('Y axis fits the data at 7D instead of a fixed 0–50%', async () => {
  const at30 = await yLabels()
  await page.getByRole('button', { name: '7 days', exact: true }).first().click()
  const at7 = await yLabels()
  const top = (xs) => Math.max(...xs.map((x) => parseFloat(x)))
  assert(at7.length >= 2 && top(at7) < 50 && top(at7) <= top(at30), `7D axis tops at ${top(at7)}% (30D ${top(at30)}%)`)
  return `30D top ${top(at30)}%, 7D top ${top(at7)}%`
})

await step('Day ticks include the last day and match across charts', async () => {
  const a = await xLabels('Adoption chart')
  const f = await xLabels('Cohort flow')
  assert(a.at(-1) === 'D07' && f.at(-1) === 'D07', `last ticks ${a.at(-1)} / ${f.at(-1)}`)
  await page.getByRole('button', { name: '30 days', exact: true }).first().click()
  return `${a.join(' ')} | ${f.join(' ')}`
})

await step('End-value tag never shares a row with a Y-axis label', async () => {
  const tag = await chart.locator('g rect[height="18"]').first().boundingBox()
  const ys = await chart.locator('text.recharts-cartesian-axis-tick-value').filter({ hasText: /%$/ }).all()
  assert(tag && ys.length >= 2, 'no tag or axis labels found')
  for (const t of ys) {
    const b = await t.boundingBox()
    if (b && tag) assert(!(b.y < tag.y + tag.height && b.y + b.height > tag.y), `label "${await t.textContent()}" overlaps the tag at y=${Math.round(tag.y)}`)
  }
  return `${ys.length} labels clear of the tag`
})

await step('Create branch is gone from the top bar and the command palette', async () => {
  assert((await page.getByRole('button', { name: 'Create branch' }).count()) === 0, 'Create branch button still shown')
  await page.keyboard.press('Control+K')
  const dlg = page.getByRole('dialog')
  await dlg.waitFor()
  assert(!/Create branch/.test(await dlg.innerText()), 'Create branch still in the palette')
  await page.keyboard.press('Escape')
  await dlg.waitFor({ state: 'detached' })
  return 'removed'
})

await step('Escape closes the saved-runs menu', async () => {
  await page.getByRole('button', { name: /^Saved runs for/ }).click()
  await page.getByText('Saved runs', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByText('Saved runs', { exact: true }).waitFor({ state: 'detached', timeout: 3000 })
})

await step('Driver graph has its own sensitivity reset', async () => {
  await page.getByRole('group', { name: /^(What moves the result|How the drivers connect) view$/ }).getByRole('button', { name: 'Graph' }).click()
  const before = await readout()
  const node = page.getByRole('img', { name: 'Causal driver graph' }).getByRole('button').first()
  await node.click()
  await showRates()
  // Only the driver pane's sliders: the price slider in the Idea tab is also a slider now.
  const slider = page.getByRole('region', { name: 'Driver impact' }).getByRole('slider').last()
  await slider.focus()
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
  await idle()
  const p50 = (t) => t.match(/P50 active\s+[\d.]+%/)?.[0]
  await page.getByRole('button', { name: 'Reset all sensitivities' }).click()
  // Sensitivity runs are debounced; wait until the readout settles back.
  const t0 = Date.now()
  while (p50(await readout()) !== p50(before) && Date.now() - t0 < 15_000) await page.waitForTimeout(250)
  assert(p50(await readout()) === p50(before), `P50 not restored after reset: ${p50(await readout())} vs ${p50(before)}`)
  assert((await page.getByRole('button', { name: 'Reset all sensitivities' }).count()) === 0, 'reset still shown')
  await page.getByRole('group', { name: /^(What moves the result|How the drivers connect) view$/ }).getByRole('button', { name: 'Impact', exact: true }).click()
})

await step('Changed inputs preview live, say so, and go away after a full Run', async () => {
  await page.getByRole('radio', { name: 'Enterprise' }).or(page.getByRole('button', { name: 'Enterprise', exact: true })).first().click()
  // The chart follows the change by itself, and the banner says it is a preview and what moved.
  const banner = page.getByTestId('stale-banner')
  await banner.waitFor({ timeout: 3000 })
  await page.getByTestId('preview-banner').waitFor({ timeout: 8000 })
  assert(/full Run/.test(await banner.innerText()), 'the preview banner should say a full Run makes the plan')
  assert(await page.getByRole('button', { name: 'Save run' }).first().isDisabled(), 'Save run enabled on a preview')
  await run.click()
  await afterRun()
  await idle()
  await banner.waitFor({ state: 'detached', timeout: 5000 })
})

await step('Enter in Repeats runs with the typed value', async () => {
  // Advanced may already be open (the example sets a market answer), so open it without toggling.
  await page.locator('details', { has: page.locator('summary', { hasText: 'Run settings' }) }).first().evaluate((d) => { d.open = true })
  const seeds = page.getByRole('spinbutton', { name: 'Repeats' })
  await seeds.fill('8')
  await seeds.press('Enter')
  await run.click()
  await afterRun()
  await idle()
  const summary = await page.locator('details summary').filter({ hasText: 'Run settings' }).innerText()
  assert(/8 repeats/.test(summary), `summary: ${summary}`)
  // Advanced stays open after switching tabs.
  await exploreTo('Customers')
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  assert(await page.getByRole('spinbutton', { name: 'Repeats' }).isVisible(), 'Advanced closed after switching tabs')
  return summary.trim()
})

await step('Customers question goes to the Run Guide thread', async () => {
  await exploreTo('Customers')
  const box = page.getByPlaceholder(/Ask about this run/).first()
  await box.fill('day 12')
  await box.press('Enter')
  await page.getByRole('radiogroup', { name: 'Explore section' }).getByRole('radio', { name: /^Ask/ }).and(page.locator('[aria-checked=true]')).waitFor({ timeout: 3000 })
  await page.getByText('day 12', { exact: true }).first().waitFor({ timeout: 3000 })
})

await step('Save run from the command palette, then the palette and button say it is saved', async () => {
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await page.keyboard.press('Control+K')
  await page.getByRole('combobox', { name: 'Command' }).fill('Save run')
  await page.getByRole('option', { name: /^Save run/ }).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]').length === 1, null, { timeout: 5000 })
  const btn = page.locator('header').getByRole('button', { name: 'Save run', exact: true })
  assert(await btn.isDisabled(), 'Save run still enabled after saving')
  assert((await btn.getAttribute('title')) === 'This run is already saved', `title: ${await btn.getAttribute('title')}`)
  await page.keyboard.press('Control+K')
  const opt = page.getByRole('option', { name: /^Save run/ })
  assert((await opt.getAttribute('aria-disabled')) === 'true' && /already saved/.test(await opt.innerText()), `palette entry: ${await opt.innerText()}`)
  await page.keyboard.press('Escape')
  for (const gone of ['Start test', 'Log result', 'See result']) assert(!(await page.getByRole('button', { name: gone, exact: true }).count()), `${gone} still shown`)
  assert(!(await page.getByRole('button', { name: /^Back up/ }).count()), 'backup button still shown')
})

await step('The report prints across pages', async () => {
  await page.getByRole('button', { name: 'Open report' }).click()
  await page.getByText(/Decision report/).first().waitFor()
  await page.emulateMedia({ media: 'print' })
  const pdf = await page.pdf({ format: 'A4', printBackground: true })
  await page.emulateMedia({ media: 'screen' })
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
  assert(pages >= 2, `PDF has ${pages} page`)
  return `${pages} pages`
})

await step('No console errors', async () => assert(errors.length === 0, errors.slice(0, 2).join(' | ')))

await browser.close()
const ok = results.filter(Boolean).length
console.log(`${ok}/${results.length} control checks passed`)
process.exit(ok === results.length ? 0 : 1)
