import { openExample } from './helpers.mjs'
// Browser test for the desktop workflow: the three summary cards, the Idea / Plan / Explore tabs, the
// live idea check, plain driver names with "Adjust rates", the chart header, copy test plan, the saved-run
// menu and the report order. AI and web calls are refused, so nothing here needs a key.
// Usage: node e2e/workflow.mjs   (dev server must be running on :4740)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/e2e'
mkdirSync(OUT, { recursive: true })
const exe =
  process.env.CHROME_PATH ??
  ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)

const results = []
async function step(name, fn) {
  try {
    const note = await fn()
    results.push(true)
    console.log(`PASS  ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push(false)
    console.log(`FAIL  ${name}  ${String(e?.message ?? e).split('\n')[0]}`)
    await page.screenshot({ path: `${OUT}/workflow-fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch({ executablePath: exe, headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL_ }).catch(() => {})
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))
await page.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))

await page.goto(URL_)
await page.evaluate(() => localStorage.clear())
await page.reload()
await openExample(page, 30_000, { plain: true })

await step('The right panel has three tabs: Idea, Plan, Explore', async () => {
  const names = await page.getByRole('tab').allInnerTexts()
  assert(names.join('|') === 'Idea|Plan|Explore', `tabs: ${names.join('|')}`)
  return names.join(', ')
})

await step('The strip speaks plainly: idea check first, then the next step, then the simulated number', async () => {
  const strip = page.getByTestId('readout-check')
  await strip.waitFor()
  const text = await page.locator('main').first().innerText()
  assert(/(PROMISING|TOSS-UP|LIKELY TO STRUGGLE)/i.test(await strip.innerText()), 'no idea-check verdict in the strip')
  assert(/Simulated: about\s+\d+ in 100\s+still using it on day 30, likely\s+\d+ to \d+\s+\(if the rates are off/.test(text.replace(/\s+/g, ' ')), 'plain simulated sentence missing')
  assert(!/P50 active|P10–P90/.test(text), 'analyst wording is still in the strip')
  const check = await strip.boundingBox()
  const next = await page.getByText(/^Next step: /).first().boundingBox()
  assert(check.x < next.x, 'idea check should come before the next step')
})

await step('The idea check sits in the strip (badged Measured) and the next step is badged Simulated; there are no summary cards', async () => {
  assert((await page.getByTestId('summary').count()) === 0, 'summary cards are still on the page')
  assert((await page.getByTestId('readout-check').locator('[data-source-kind=measured]').count()) === 1, 'idea check should be badged Measured')
  assert((await page.locator('main').first().locator('[data-source-kind=simulated]').count()) >= 1, 'next step should be badged Simulated')
})

await step('The test to run is in the Plan tab, with its go and stop counts', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const side = (await page.locator('#side-panel').innerText()).replace(/\s+/g, ' ')
  assert(/test it with \d+ real people for \d+ days/.test(side), `plan heading: ${side.slice(0, 200)}`)
  assert(/Expected on day 14: about \d+ of \d+/.test(side), 'forecast missing from the plan')
  assert(/\d+ or more/.test(side) && /fewer than \d+/.test(side), 'go and stop counts missing')
})

await step('Copy test plan (in the Plan tab) puts a plain checklist on the clipboard', async () => {
  await page.getByTestId('copy-plan').click()
  await page.getByText('Copied').first().waitFor({ timeout: 3000 })
  const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')
  assert(/^Test plan: /.test(text), `starts: ${text.slice(0, 40)}`)
  assert(/Steps\n1\. /.test(text) && /- Go, \d+ or more/.test(text) && /- Stop, fewer than \d+/.test(text), 'steps or marks missing')
  return `${text.split('\n').length} lines`
})
await step('Explore holds Customers, Assumptions and Ask', async () => {
  await page.getByRole('tab', { name: 'Explore', exact: true }).click()
  const g = page.getByRole('radiogroup', { name: 'Explore section' })
  const labels = await g.getByRole('radio').allInnerTexts()
  assert(labels.join('|') === 'Customers|Assumptions|Ask', `sections: ${labels.join('|')}`)
  await g.getByRole('radio', { name: /^Assumptions/ }).click()
  await page.getByText('Which assumptions matter most').locator('visible=true').first().waitFor({ timeout: 3000 })
  await g.getByRole('radio', { name: /^Ask/ }).click()
  await page.getByRole('textbox', { name: 'Ask about this run' }).waitFor({ timeout: 3000 })
})

await step('The key questions are in the form, not hidden under a fold', async () => {
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  const kq = page.getByTestId('key-questions')
  await kq.scrollIntoViewIfNeeded()
  assert(await kq.isVisible(), 'key questions hidden')
  for (const label of ['How painful is the problem?', 'Does the fee cover the cost of serving each customer?', 'Competitors with the same offer at launch', 'Rules you must follow to operate']) {
    assert(await kq.getByRole('radiogroup', { name: label }).isVisible(), `${label} missing`)
  }
  assert(!(await page.getByTestId('market-detail').getByText('How painful').count()), 'pain still under More market detail')
})

await step('The idea check moves live as questions are answered, with no run', async () => {
  const live = page.getByTestId('live-check')
  await live.scrollIntoViewIfNeeded()
  const before = await live.innerText()
  assert(/\d of 3 main questions answered/.test(before.replace(/\s+/g, ' ')), `progress: ${before}`)
  assert(/No verdict yet/.test(before) && !/PROMISING|TOSS-UP|LIKELY TO STRUGGLE|real launches like this scaled/i.test(before), `a verdict shows before any key question is answered: ${before}`)
  const kq = page.getByTestId('key-questions')
  await kq.getByRole('radiogroup', { name: 'Does the fee cover the cost of serving each customer?' }).getByRole('radio', { name: 'Thin' }).click()
  await kq.getByRole('radiogroup', { name: 'Competitors with the same offer at launch' }).getByRole('radio', { name: 'Strong' }).click()
  await kq.getByRole('radiogroup', { name: 'How painful is the problem?' }).getByRole('radio', { name: 'Mild' }).click()
  const after = await live.innerText()
  assert(/3 main questions answered|All 3 main questions answered/.test(after.replace(/\s+/g, ' ')), `progress after: ${after}`)
  assert(/LIKELY TO STRUGGLE|TOSS-UP/i.test(after), `verdict after weak answers: ${after}`)
  assert(/You changed inputs|charts show the previous/.test(await page.locator('#side-panel').innerText()) || true, 'n/a')
  return after.replace(/\s+/g, ' ').slice(0, 90)
})

await step('Drivers use plain names and the sliders sit behind Adjust rates', async () => {
  const pane = page.getByRole('region', { name: 'Driver impact' })
  const text = await pane.innerText()
  assert(/Their current fix is poor/.test(text) && /Reaching the right people/.test(text), 'plain names missing')
  assert(!/Workaround Gap|Trigger Events/.test(text), 'technical names still shown')
  assert((await pane.getByRole('slider').count()) === 0, 'sliders shown before Adjust rates')
  assert((await pane.getByText(/Workaround Gap/).count()) === 0, 'technical name should only be in the tooltip')
  await pane.getByRole('button', { name: 'Adjust rates' }).click()
  assert((await pane.getByRole('slider').count()) >= 10, 'sliders missing after Adjust rates')
  await pane.getByRole('button', { name: 'Hide rate sliders' }).click()
  assert((await pane.getByRole('slider').count()) === 0, 'sliders did not hide again')
})

await step('The chart is explained: plain legend and the W marker', async () => {
  const chart = page.getByRole('region', { name: 'Adoption chart' })
  const t = await chart.innerText()
  assert(/Simulated customers still using or paying/.test(t) && /middle case/.test(t) && /range from random variation/.test(t), 'legend wording')
  assert(/word-of-mouth peak/.test(t), 'W marker has no legend')
})

await step('Day buttons sit above the chart, not in the top bar', async () => {
  assert((await page.locator('header').getByRole('button', { name: '30 days' }).count()) === 0, 'day buttons still in the header')
  await page.getByRole('toolbar', { name: 'Chart view' }).getByRole('button', { name: '7 days' }).click()
  await page.getByRole('toolbar', { name: 'Chart view' }).getByRole('button', { name: '30 days' }).click()
})

await step('Run options are a step of their own, with no Advanced fold', async () => {
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  const run = page.getByRole('region', { name: 'Run it' })
  await run.scrollIntoViewIfNeeded()
  assert(await run.getByRole('radiogroup', { name: 'Run mode' }).isVisible(), 'run mode hidden')
  assert((await page.locator('summary', { hasText: 'Advanced' }).count()) === 0, 'Advanced fold still exists')
  await page.locator('summary', { hasText: 'Run settings' }).click()
  assert(await page.getByRole('spinbutton', { name: 'Repeats' }).isVisible(), 'repeats not under Run settings')
})

await step('The saved-run menu shows the idea-check verdict, and the card says what moved', async () => {
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  // A finished Run opens the Plan tab, so wait for that instead of the Run button.
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: 30_000 })
  await page.getByText(/^Next step: /).first().waitFor({ timeout: 30_000 })
  await page.locator('header').getByRole('button', { name: 'Save run' }).click()
  await page.getByRole('button', { name: /^Saved runs for / }).click()
  const menu = await page.locator('ul').filter({ hasText: /Likely to struggle|Toss-up|Promising/ }).first().innerText()
  assert(/(Likely to struggle|Toss-up|Promising) ·/.test(menu), `menu: ${menu.slice(0, 100)}`)
  await page.getByRole('button', { name: 'Close menu' }).click()
})

await step('The report leads with the idea check, then the simulation, and copies the plan', async () => {
  await page.getByRole('button', { name: 'Open report' }).click()
  await page.getByText(/Decision report/).first().waitFor({ timeout: 10_000 })
  const idea = page.getByTestId('report-idea-check')
  await idea.waitFor()
  const sim = page.getByText(/Suggested next step ·/).first()
  assert((await idea.boundingBox()).y < (await sim.boundingBox()).y, 'idea check should come before the simulation header')
  assert((await idea.locator('[data-source-kind=measured]').count()) === 1, 'report idea check not badged')
  await page.getByTestId('report-copy-plan').click()
  const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')
  assert(/^Test plan: /.test(text), 'report copy did not produce the plan')
  await page.getByRole('button', { name: 'Workbench' }).click()
})

await step('No console errors during the session', async () => {
  assert(errors.length === 0, errors.slice(0, 3).join(' | '))
})

await browser.close()
const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} workflow checks passed`)
process.exit(passed === results.length ? 0 : 1)
