import { openExample } from './helpers.mjs'
// Browser test for Market evidence with a fixed /api/evidence response, so results are repeatable.
// Usage: node e2e/evidence.mjs   (dev server must be running on :4740)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/e2e'
mkdirSync(OUT, { recursive: true })
const exe =
  process.env.CHROME_PATH ??
  ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)

const fact = (id, kind, claim, quote, suggestion) => ({ id, kind, claim, quote, url: `https://example.com/${id}`, title: `Source ${id}`, suggestion, status: 'pending' })
const EVIDENCE = {
  searchedAt: '2026-12-05T04:00:00.000Z',
  queries: ['q1', 'q2', 'q3'],
  readPages: false,
  dropped: 1,
  facts: [
    fact('F1', 'price', 'Handyman plans cost about $45 a month.', 'cost $45 per month on average', { target: 'currentSpend', value: 45, note: 'What people pay today.' }),
    fact('F2', 'competitor', 'Many strong alternatives exist.', 'dozens of well-funded rivals', { target: 'sensitivity', driver: 'competitor_pressure', value: 1.4, note: 'Lots of competition.' }),
    fact('F3', 'demand', 'The market is growing.', 'expected to grow 8% a year', undefined),
  ],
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
    await page.screenshot({ path: `${OUT}/evidence-fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch({ executablePath: exe, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))
let evidenceCalls = 0
await page.route('**/api/status', (r) => r.fulfill({ json: { ai: true, firecrawl: true, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
// The page opens AI-assisted when a key is reported; a review with no adjustments keeps the numbers equal to the baseline.
await page.route('**/api/ai-assist', (r) => r.fulfill({ json: { segmentAdjust: {}, rationale: {}, calls: 4, cap: 100 } }))
await page.route('**/api/evidence', async (r) => {
  evidenceCalls++
  const body = r.request().postDataJSON()
  if (!body?.brief?.coreOffer) return r.fulfill({ status: 400, json: { error: 'no brief' } })
  await new Promise((res) => setTimeout(res, 300))
  return r.fulfill({ json: { ...EVIDENCE, readPages: !!body.readPages } })
})

const p50 = async () => simPct(await page.locator('main').first().innerText())
// A Run press opens the plan when the run finishes; go back to the inputs for the next step.
const afterRun = async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: 120_000 })
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
}
const idle = () => page.getByText(/Running \d+%/).waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
const spend = () => page.getByLabel('They pay today / month (USD, optional)')
const openDetail = () => page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true })
const panel = () => page.getByRole('region', { name: 'Market evidence' })

await page.goto(URL_)
await openExample(page, 30_000, { plain: true })
await page.evaluate(() => localStorage.clear())
let base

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

await step('Find market evidence shows quoted facts and changes nothing yet', async () => {
  await idle()
  base = await p50()
  await page.locator('details[aria-label="Check the market"]').evaluateAll((ds) => ds.forEach((d) => { d.open = true }))
  await page.getByRole('checkbox', { name: /Read full pages/ }).check()
  await page.getByRole('button', { name: 'Find market evidence' }).click()
  await page.getByText('Handyman plans cost about $45 a month.').waitFor({ timeout: 10_000 })
  const text = await panel().innerText()
  assert(/“cost \$45 per month on average”/.test(text), 'quote not shown')
  assert(/0 of 3 used/.test(text), 'counter wrong')
  assert(/Background only/.test(text), 'fact without suggestion not labelled')
  await openDetail()
  assert((await spend().inputValue()) === '', 'input changed before accepting')
  assert((await p50()) === base, 'result changed before accepting')
  return `P50 ${base}, ${evidenceCalls} call`
})

await step('Use sets the visible input; Run updates the result', async () => {
  await page.getByRole('button', { name: 'Use: Set "what they pay today" to $45/month' }).click()
  assert((await p50()) === base, 'Use started a run')
  await page.getByRole('button', { name: /^Run$/ }).click()
  await afterRun()
  await idle()
  await openDetail()
  assert((await spend().inputValue()) === '45', `spend is ${await spend().inputValue()}`)
  assert(/1 of 3 used/.test(await panel().innerText()), 'counter not updated')
  assert(/compared with \$45\/month \(what they pay today\)/.test(await page.getByTestId('price-summary').innerText()), 'price reference not updated')
  return `P50 ${base} -> ${await p50()}`
})

await step('Driver suggestion moves the slider value', async () => {
  await page.getByRole('button', { name: 'Use: Raise Competitor Pressure to 1.4×' }).click()
  await page.getByRole('button', { name: /^Run$/ }).click()
  await afterRun()
  await idle()
  assert(/2 of 3 used/.test(await panel().innerText()), 'counter not updated')
  return `P50 now ${await p50()}`
})

await step('Undo restores the founder values and the original result', async () => {
  await page.getByRole('button', { name: 'Undo: Raise Competitor Pressure to 1.4×' }).click()
  await idle()
  await page.getByRole('button', { name: 'Undo: Set "what they pay today" to $45/month' }).click()
  await page.getByRole('button', { name: /^Run$/ }).click()
  await afterRun()
  await idle()
  await openDetail()
  assert((await spend().inputValue()) === '', 'spend not restored')
  assert((await p50()) === base, `P50 ${await p50()} != ${base}`)
  assert(/0 of 3 used/.test(await panel().innerText()), 'counter not reset')
})

await step('Ignore marks a fact without changing inputs', async () => {
  await page.getByRole('button', { name: 'Ignore' }).first().click()
  assert(/Ignored/.test(await panel().innerText()), 'not marked ignored')
  await openDetail()
  assert((await spend().inputValue()) === '', 'input changed')
  await page.getByRole('button', { name: 'Undo ignore' }).click()
})

await step('Saved run keeps the evidence and the report lists the change', async () => {
  await page.getByRole('button', { name: 'Use: Set "what they pay today" to $45/month' }).click()
  await page.getByRole('button', { name: /^Run$/ }).click()
  await afterRun()
  await idle()
  await page.getByRole('button', { name: 'Save run', exact: true }).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]').length === 1, null, { timeout: 5000 })
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]'))
  assert(saved[0]?.evidence?.facts?.find((f) => f.id === 'F1')?.status === 'accepted', 'evidence not saved with run')
  await page.getByRole('button', { name: 'Open report' }).click()
  const body = await page.locator('article').innerText()
  assert(/3 quoted facts found on the web, \d+ for the idea and \d+ against it\. 1 was used to change inputs/.test(body), 'report summary missing')
  assert(/Inputs changed by market evidence/.test(body) && /Set "what they pay today" to \$45\/month/.test(body), 'report change list missing')
  await page.screenshot({ path: `${OUT}/evidence-report.png`, fullPage: true })
  await page.getByRole('button', { name: 'Workbench' }).click()
  await page.getByText(/^Next step: /).first().waitFor()
})

await step('Screenshot of the panel', async () => {
  await panel().scrollIntoViewIfNeeded()
  await panel().screenshot({ path: `${OUT}/evidence-panel.png` })
})

await step('Several prices: the middle one is offered, rivals are named, "Use all that apply" takes it, and the change is shown', async () => {
  const many = {
    ...EVIDENCE,
    facts: [
      fact('F1', 'price', 'Plan A costs $30 a month.', 'costs $30 per month', { target: 'currentSpend', value: 30, note: '' }),
      fact('F2', 'price', 'Plan B costs $45 a month.', 'costs $45 per month', { target: 'currentSpend', value: 45, note: '' }),
      fact('F3', 'price', 'Plan C costs $60 a month.', 'costs $60 per month', { target: 'currentSpend', value: 60, note: '' }),
      fact('F4', 'competitor', 'Many strong alternatives exist.', 'dozens of well-funded rivals', { target: 'sensitivity', driver: 'competitor_pressure', value: 1.4, note: '' }),
      fact('F5', 'complaint', 'Some say it is hard to switch.', 'hard to switch away', { target: 'sensitivity', driver: 'switching_cost', value: 1.3, note: '' }),
      fact('F6', 'complaint', 'Others say switching is easy.', 'easy to switch away', { target: 'sensitivity', driver: 'switching_cost', value: 0.7, note: '' }),
    ],
  }
  await page.route('**/api/evidence', (r) => r.fulfill({ json: many }))
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  // Earlier steps left $45 in the field and searching again keeps inputs, so start this one from empty.
  await openDetail()
  await spend().fill('')
  await spend().blur()
  await page.locator('details[aria-label="Check the market"]').evaluateAll((ds) => ds.forEach((d) => { d.open = true }))
  await panel().getByRole('button', { name: 'Search again' }).click()
  await page.getByText('Plan A costs $30 a month.').waitFor({ timeout: 10_000 })
  const mid = page.getByTestId('price-middle')
  assert(/3 prices found/.test(await mid.innerText()) && /\$45\/month/.test(await mid.innerText()) && /F2/.test(await mid.innerText()), `middle price note: ${await mid.innerText()}`)
  assert((await page.getByTestId('fact-replaces').count()) >= 3, 'rival notes missing')
  assert(/Competes with/.test(await page.getByTestId('fact-replaces').first().innerText()), 'rival wording')
  await panel().getByRole('button', { name: 'Use all that apply' }).click()
  const t = await panel().innerText()
  assert(/Used 2 facts\. 1 input left for you to choose, because the facts disagree\./.test(t), `bulk message: ${t.slice(0, 400)}`)
  assert(/2 of 6 used/.test(t), 'counter after bulk')
  const line = page.getByTestId('fact-change').first()
  assert(/Price reference: .* → \$45(\.\d+)? \(what they pay today\)/.test(await line.innerText()) || /Competitor Pressure: 1\.0× → 1\.4×/.test(await line.innerText()), `change line: ${await line.innerText()}`)
  assert((await page.getByTestId('fact-change').count()) === 2, 'one change line per used fact')
  // Switching to a different price replaces the first and says so.
  await panel().getByRole('button', { name: 'Use: Set "what they pay today" to $60/month' }).click()
  assert((await page.getByTestId('fact-change').count()) === 2, 'still one fact in use per input')
  assert(/3 of 6 used|2 of 6 used/.test(await panel().innerText()), 'counter after replace')
  await panel().getByRole('button', { name: 'Undo: Set "what they pay today" to $60/month' }).click()
  await openDetail()
  assert((await spend().inputValue()) === '', 'spend not restored to the founder value after undo')
})

await step('No console errors', async () => {
  assert(errors.length === 0, errors.join(' | ').slice(0, 300))
})

await browser.close()
const ok = results.filter(Boolean).length
console.log(`\n${ok}/${results.length} evidence flows passed`)
process.exit(ok === results.length ? 0 : 1)
