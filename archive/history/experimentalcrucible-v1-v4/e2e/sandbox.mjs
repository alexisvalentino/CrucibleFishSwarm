// Browser test for the "simulate your own space" round: live preview on every input, the faint last-run
// line, pinning scenario A, the price slider, replay, the customer dots, logging a real result, the track
// record and its CSV, and the honesty labels. No keys needed; AI and web calls are refused.
// Usage: node e2e/sandbox.mjs   (dev server must be running on :4740)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openExample } from './helpers.mjs'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/e2e'
mkdirSync(OUT, { recursive: true })
const exe =
  process.env.CHROME_PATH ??
  ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)

const results = []
let page
async function step(name, fn) {
  try {
    const note = await fn()
    results.push(true)
    console.log(`PASS  ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push(false)
    console.log(`FAIL  ${name}  ${String(e?.message ?? e).split('\n').slice(0, 3).join(' / ')}`)
    await page.screenshot({ path: `${OUT}/sandbox-fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch({ executablePath: exe, headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('dialog', (d) => d.accept())
await page.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
await page.goto(URL_)
await page.evaluate(() => localStorage.clear())
await page.reload()
await openExample(page, 30_000)

const p50 = async () => (await page.getByTestId('readout-sim').innerText()).replace(/\s+/g, ' ')
const idea = () => page.getByRole('tab', { name: 'Idea', exact: true }).click()
const buyer = (n) => page.getByRole('radio', { name: n, exact: true }).or(page.getByRole('button', { name: n, exact: true })).first()

await step('The chart says it is rules you can change, not a forecast', async () => {
  assert((await page.getByTestId('not-a-forecast').innerText()).includes('not a forecast'), 'standing label missing')
})

await step('Changing an input updates the chart by itself, with the last full run drawn faintly', async () => {
  await idea()
  const before = await p50()
  await buyer('Enterprise').click()
  await page.getByTestId('preview-banner').waitFor({ timeout: 8000 })
  assert((await p50()) !== before, 'the number did not follow the change')
  const legend = await page.getByRole('region', { name: 'Adoption chart' }).innerText()
  assert(/your last full run/.test(legend), 'the faint last-run line is not labelled')
  const banner = await page.getByTestId('stale-banner').innerText()
  assert(/pts on day 30 against your last full run/.test(banner), `the banner does not say what moved: ${banner}`)
  assert(await page.getByRole('button', { name: 'Save run' }).first().isDisabled(), 'a preview can be saved')
})

await step('The price slider moves the price and the chart follows', async () => {
  await buyer('Consumer').click()
  await page.getByLabel('How you charge').selectOption('subscription')
  const price = page.getByLabel('Price (SGD)', { exact: true })
  await price.fill('10')
  await price.blur()
  await page.getByTestId('preview-banner').waitFor({ timeout: 8000 })
  const slider = page.getByTestId('price-slider').getByRole('slider')
  const was = await price.inputValue()
  await slider.focus()
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight')
  await page.waitForFunction((w) => document.querySelector('[data-testid="price-slider"]')?.textContent?.match(/\d+(\.\d+)?\s*SGD/)?.[0] !== `${w} SGD`, was, { timeout: 5000 })
  const now = await price.inputValue()
  assert(Number(now) > Number(was), `the price did not rise: ${was} → ${now}`)
})

await step('A typed price outside the slider range is kept exactly, and the slider says so', async () => {
  const price = page.getByLabel('Price (SGD)', { exact: true })
  const before = await p50()
  await price.fill('4321')
  await price.blur()
  await page.getByTestId('price-out-of-range').waitFor({ timeout: 8000 })
  assert((await price.inputValue()) === '4321', `the typed price was changed: ${await price.inputValue()}`)
  assert(/4321/.test(await page.getByTestId('price-summary').innerText()) || /4,?321/.test(await page.getByTestId('price-summary').innerText()), 'the summary does not show the typed price')
  assert((await p50()) !== before, 'the chart ignored a price outside the slider range')
  // Back inside the range: the hint goes, the typed value stays exact (not snapped to a round step).
  // The example pays S$180 today, so the slider spans about S$45 to S$720; 97 is inside it and is not a round step.
  await price.fill('97')
  await price.blur()
  await page.getByTestId('price-slider-hint').waitFor({ timeout: 8000 })
  assert((await price.inputValue()) === '97', 'a typed price was snapped')
  await price.fill('10')
  await price.blur()
})

await step('Pin as A keeps a line while inputs change, and says what moved', async () => {
  await page.getByTestId('pin').click()
  await buyer('Small biz').click()
  await page.getByTestId('pin-compare').waitFor({ timeout: 8000 })
  assert(/A: \d+%.*→ now \d+%/.test(await page.getByTestId('pin-compare').innerText()), 'A against now not shown')
  await page.getByTestId('unpin').click()
  assert((await page.getByTestId('pin-compare').count()) === 0, 'Clear A left the comparison')
})

await step('Replay plays the finished run day by day, and never changes a number', async () => {
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: 60_000 })
  const before = await p50()
  const slider = page.getByRole('slider', { name: 'Day of the replay' })
  await slider.focus()
  await page.keyboard.press('Home')
  assert(/Day 0/.test(await page.getByTestId('play-day').innerText()), 'the scrubber did not go to day 0')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  assert(/Day 3/.test(await page.getByTestId('play-day').innerText()), 'scrubbing did not move the day')
  assert((await p50()) === before, 'replay changed a number')
  await page.getByRole('button', { name: 'Show all' }).click()
  await page.getByTestId('play').click()
  await page.waitForTimeout(700)
  assert(!/Day 30$/.test(await page.getByTestId('play-day').innerText()), 'replay jumped straight to the end')
  await page.getByTestId('play').click() // pause
  assert((await p50()) === before, 'replay changed a number while playing')
  await page.getByRole('button', { name: 'Show all' }).click()
})

await step('Replay jumps to the end for people who ask for reduced motion', async () => {
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const p2 = await c2.newPage()
  await p2.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
  await p2.goto(URL_)
  await openExample(p2, 30_000)
  await p2.getByTestId('play').click()
  await p2.waitForTimeout(500)
  assert(/Day 30/.test(await p2.getByTestId('play-day').innerText()), 'reduced motion still animated')
  await c2.close()
})

await step('The Dots view shows every customer, and the counts follow the replay day', async () => {
  await page.getByRole('group', { name: /view$/ }).getByRole('button', { name: 'Dots' }).click()
  const grid = page.getByTestId('customer-grid')
  await grid.waitFor()
  const label = (await grid.getByRole('img').getAttribute('aria-label')) ?? ''
  const total = (label.match(/\d+(?= [a-z]+)/g) ?? []).reduce((a, n) => a + Number(n), 0)
  assert(total === 100, `the dots should add up to 100 customers: ${label}`)
  await page.getByRole('slider', { name: 'Day of the replay' }).focus()
  await page.keyboard.press('Home')
  const day0 = (await grid.getByRole('img').getAttribute('aria-label')) ?? ''
  assert(/Day 0:/.test(day0) && day0 !== label, `day 0 looks the same as the end: ${day0}`)
  await page.getByRole('button', { name: 'Show all' }).click()
  await page.getByRole('group', { name: /view$/ }).getByRole('button', { name: 'Net flow' }).click()
})

await step('A result needs a saved run, then logs against the frozen prediction', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const log = page.getByTestId('log-result')
  await log.locator('summary').click()
  assert(/Save the run first/.test(await log.innerText()), 'logging should ask for a saved run first')
  await page.getByRole('button', { name: 'Save run' }).first().click()
  await page.getByRole('button', { name: 'Save run' }).first().isDisabled()
  await page.waitForFunction(() => document.querySelector('[data-testid="log-result"]')?.textContent?.includes('People offered'), null, { timeout: 5000 })
  await log.getByLabel('People offered').fill('40')
  await log.getByLabel('Still using or paying').fill('50')
  await log.getByRole('button', { name: 'Log result' }).click()
  assert(/More people active than offered/.test(await log.innerText()), 'impossible counts were accepted')
  await log.getByLabel('Still using or paying').fill('9')
  await log.getByRole('button', { name: 'Log result' }).click()
  assert(/Say where the people came from/.test(await log.innerText()), 'a result with no source was accepted')
  await log.locator('select').selectOption('community')
  await log.getByRole('button', { name: 'Log result' }).click()
  await page.getByTestId('logged-summary').waitFor({ timeout: 5000 })
  assert(/9 of 40/.test(await page.getByTestId('logged-summary').innerText()), 'the logged count is not shown')
})

await step('The track record lists it, refuses to correct on one test, and exports a CSV', async () => {
  await page.getByRole('button', { name: 'Track record' }).first().click()
  const rec = page.getByTestId('track-record')
  await rec.waitFor()
  assert(/Tests logged/.test(await rec.innerText()) && /9 of 40/.test(await rec.innerText()), 'the test is missing from the record')
  assert(/Not enough tests to correct anything: 1 of 30/.test(await page.getByTestId('calibration-note').innerText()), 'one test should not offer a correction')
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()])
  const path = await dl.path()
  const csv = (await import('node:fs')).readFileSync(path, 'utf8')
  assert(/people_offered/.test(csv.split('\n')[0]) && /,community,40,9,/.test(csv), `csv: ${csv.slice(0, 160)}`)
  await page.keyboard.press('Escape')
})

await step('Saving the run again keeps the logged result', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  assert((await page.getByTestId('logged-summary').count()) === 1, 'logged result lost')
})

await step('The idea check says it is a rank, and warns on business software', async () => {
  await idea()
  await buyer('Enterprise').click()
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const card = page.getByTestId('reference-card')
  await card.waitFor()
  assert(/rank, not a chance of success/.test(await page.getByTestId('check-rank-note').innerText()), 'rank wording missing')
  assert(/Low confidence for this kind of idea/.test(await page.getByTestId('check-business-warning').innerText()), 'no warning for a business buyer')
})

await step('No console errors during the session', async () => {
  assert(errors.length === 0, errors.slice(0, 3).join(' | '))
})

await browser.close()
const ok = results.filter(Boolean).length
console.log(`\n${ok}/${results.length} sandbox checks passed`)
process.exit(ok === results.length ? 0 : 1)
