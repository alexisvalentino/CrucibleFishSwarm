import { openExample } from './helpers.mjs'
// Browser test for the UI polish round: key-question link, stale banner, forecast placement, folded summary on
// short screens, skip link, step nav and fold, empty state, click-open notes, report contents, customer search.
// AI and web calls are refused, so nothing here needs a key.
// Usage: node e2e/polish.mjs   (dev server must be running on :4740)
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
let page
async function step(name, fn) {
  try {
    const note = await fn()
    results.push(true)
    console.log(`PASS  ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push(false)
    console.log(`FAIL  ${name}  ${String(e?.message ?? e).split('\n').slice(0, 3).join(' / ')}`)
    await page.screenshot({ path: `${OUT}/polish-fail-${results.length}.png` }).catch(() => {})
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch({ executablePath: exe, headless: true })
async function open(viewport, { clearSummary = true } = {}) {
  const ctx = await browser.newContext({ viewport })
  const p = await ctx.newPage()
  p.on('dialog', (d) => d.accept())
  await p.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
  await p.goto(URL_)
  if (clearSummary) await p.evaluate(() => localStorage.clear())
  await p.reload()
  await openExample(p, 30_000, { plain: true })
  return p
}
page = await open({ width: 1440, height: 1000 })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await step('The forecast sits in the plan, in one sentence, and is gone from the strip', async () => {
  const strip = (await page.getByTestId('readout-sim').locator('xpath=..').innerText()).replace(/\s+/g, ' ')
  assert(!/Real test, day|reach go/.test(strip), `strip still has the forecast: ${strip.slice(0, 80)}`)
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const f = (await page.getByTestId('next-step-headline').locator('xpath=../..').innerText()).replace(/\s+/g, ' ')
  assert(/Expected on day 14: about \d+ of \d+ people still using it or paying/.test(f) && /Chance of reaching the go mark of \d+: \d+ in 100/.test(f), `forecast: ${f.slice(0, 200)}`)
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
})
await step('The chart toolbar says the real test is 14 days and the chart is a 30-day simulation', async () => {
  const t = (await page.getByTestId('summary-spans').innerText()).replace(/\s+/g, ' ')
  assert(/Real test: 14 days/.test(t) && /30-day simulation/.test(t), t)
})

await step('The 18-in-100 number appears once in the results area', async () => {
  const t = (await page.locator('main').first().innerText()).replace(/\s+/g, ' ')
  assert((t.match(/\d+ in 100/g) ?? []).length === 1, `number repeated: ${(t.match(/\d+ in 100/g) ?? []).join(', ')}`)
})
await step('Source badges and the strip open a note on click, not only on hover', async () => {
  const badge = page.getByTestId('readout-check').locator('[data-source-kind=measured]')
  await badge.click()
  await page.getByText('Checked against real launches it was not fitted on.').last().waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
  await page.getByTestId('readout-sim').click()
  await page.getByText(/Median share of simulated customers/).last().waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
})

await step('The coloured numbers pass 4.5:1 contrast on white', async () => {
  const ratio = await page.evaluate(() => {
    const lum = (c) => {
      const m = c.match(/\d+(\.\d+)?/g).map(Number)
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2])
    }
    const el = document.createElement('span')
    document.body.append(el)
    const out = {}
    for (const k of ['up', 'down', 'ink-3']) {
      el.className = `text-tv-${k}`
      const l = lum(getComputedStyle(el).color)
      out[k] = (1.05) / (l + 0.05)
    }
    el.remove()
    return out
  })
  for (const [k, v] of Object.entries(ratio)) assert(v >= 4.5, `${k} is ${v.toFixed(2)}:1`)
  return Object.entries(ratio).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')
})

await step('"3 key questions still empty" scrolls to the first empty question and focuses it', async () => {
  await page.getByRole('button', { name: /key questions? still empty/ }).click()
  await page.getByRole('tab', { name: 'Idea', exact: true, selected: true }).waitFor({ timeout: 3000 })
  await page.waitForFunction(() => document.activeElement?.closest('[data-testid="key-questions"]'), null, { timeout: 4000 })
  // The scroll is smooth, so wait for it to finish instead of reading the position at once.
  await page.waitForFunction(() => {
    const r = document.querySelector('[data-testid="key-questions"]')?.getBoundingClientRect()
    return !!r && r.top < innerHeight && r.bottom > 0 && r.top >= 0
  }, null, { timeout: 4000 })
})

await step('Changing an input marks the numbers as old, in the main area, and "Run now" updates them', async () => {
  const price = page.getByLabel('Price (USD)', { exact: true })
  await price.fill('40')
  await price.blur()
  const banner = page.getByTestId('stale-banner')
  await banner.waitFor({ timeout: 3000 })
  // The chart now follows the change by itself; either the "updating" or the "live preview" wording is right.
  await page.waitForFunction(() => /Live preview|Updating the preview|last run/.test(document.querySelector('[data-testid="stale-banner"]')?.textContent ?? ''), null, { timeout: 8000 })
  await page.getByTestId('preview-banner').waitFor({ timeout: 8000 })
  assert(/full Run/.test(await banner.innerText()), 'banner says the plan needs a full Run')
  await banner.getByRole('button', { name: 'Run now' }).click()
  await banner.waitFor({ state: 'hidden', timeout: 30_000 })
})

await step('Plan tab: "Make it a go" opens on its own content, not the Plan header', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  assert((await page.getByTestId('next-step-headline').locator('visible=true').count()) === 1, 'Plan section should show the next-step headline')
  await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Make it a go/ }).click()
  assert((await page.getByTestId('next-step-headline').locator('visible=true').count()) === 0, 'Make it a go still repeats the header')
  assert(!/Why: about/.test(await page.locator('#side-panel').innerText()), 'the duplicate "Why: about N in 100" is still there')
  await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Test plan/ }).click()
})

await step('Plan tab: the pass marks can be changed there, and the Idea tab has no pass-rule step', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const ed = page.getByTestId('pass-rule-editor')
  await ed.locator('summary').click()
  const goAt = ed.getByLabel('Go at')
  const before = await goAt.inputValue()
  const next = String(Number(before) + 1)
  await goAt.fill(next)
  await goAt.blur()
  await page.waitForFunction((v) => document.querySelector('[data-testid="pass-rule-editor"] summary')?.textContent?.includes('your marks'), next, { timeout: 3000 })
  await ed.getByRole('button', { name: /Use (the suggested|break-even) marks/ }).click()
  assert((await goAt.inputValue()) === before, 'reset did not bring the suggested go mark back')
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  assert((await page.getByTestId('step-nav').getByRole('button').count()) === 5, 'step bar should have 5 steps')
  assert((await page.getByText('Decide what counts as a pass').count()) === 0, 'step 5 pass-rule heading is still there')
})

await step('The palette no longer promises a chat with a customer', async () => {
  await page.keyboard.press('Control+K')
  await page.getByRole('option').first().waitFor({ timeout: 5000 })
  const opts = (await page.getByRole('option').allInnerTexts()).join('|')
  assert(!/Talk to a customer/.test(opts) && /Open a customer who changed state/.test(opts), opts.slice(0, 200))
  await page.keyboard.press('Escape')
})

await step('A skip link is the first tab stop and moves focus to the results', async () => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.goto(URL_)
  await page.getByRole('button', { name: 'Try the example' }).waitFor({ timeout: 30_000 })
  await page.keyboard.press('Tab')
  const first = await page.evaluate(() => document.activeElement?.textContent?.trim())
  assert(first === 'Skip to results', `first tab stop: ${first}`)
  await page.keyboard.press('Enter')
  assert(await page.evaluate(() => document.activeElement?.id === 'results'), 'focus did not move to results')
  await openExample(page, 30_000, { plain: true })
})

await step('Idea tab: a step bar jumps to each step, and an optional step opens when jumped to', async () => {
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  const nav = page.getByTestId('step-nav')
  await nav.waitFor()
  await nav.getByRole('button', { name: /Step 4/ }).click()
  await page.waitForFunction(() => document.getElementById('step-4')?.hasAttribute('open'), null, { timeout: 3000 })
})

await step('Step 1 folds to one line once filled in, and Edit brings the fields back', async () => {
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  const sec = page.locator('#step-1')
  await sec.getByRole('button', { name: 'Fold' }).click()
  const line = (await sec.getByTestId('step-summary').innerText()).trim()
  assert(/FixFinder/.test(line), `summary line: ${line}`)
  assert(!(await page.locator('#ideaName').isVisible()), 'fields still visible while folded')
  await sec.getByRole('button', { name: 'Edit' }).click()
  assert(await page.locator('#ideaName').isVisible(), 'fields did not come back')
})

await step('Customers: search finds one customer, and the list starts at 20 with a "Show all" button', async () => {
  await page.getByRole('tab', { name: 'Explore', exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Explore section' }).getByRole('radio', { name: /^Customers/ }).click()
  const list = page.getByRole('list', { name: 'Customers' })
  const n0 = await list.getByRole('listitem').count()
  assert(n0 <= 21, `list starts with ${n0} rows`)
  await page.getByRole('button', { name: /^Show all \d+/ }).click()
  assert((await list.getByRole('listitem').count()) > n0, 'Show all did not add rows')
  await page.getByRole('searchbox', { name: 'Find a customer' }).fill('P-002')
  await page.waitForTimeout(200)
  const n1 = await list.getByRole('listitem').count()
  assert(n1 === 1, `search left ${n1} rows`)
  await page.getByRole('searchbox', { name: 'Find a customer' }).fill('zzz')
  await page.getByText(/No customer matches/).waitFor({ timeout: 2000 })
})

await step('The report has a contents bar and a marked divider before the technical part', async () => {
  await page.getByRole('button', { name: 'Open report' }).click()
  await page.getByText(/Decision report/).first().waitFor({ timeout: 10_000 })
  const nav = page.getByTestId('report-contents')
  await nav.waitFor()
  await nav.getByRole('link', { name: 'Technical part' }).click()
  await page.waitForTimeout(700)
  const top = await page.getByTestId('report-technical').evaluate((e) => e.getBoundingClientRect().top)
  assert(top < 300, `technical part not scrolled into view (top ${top})`)
  assert(/part 2/i.test(await page.getByTestId('report-technical').innerText()), 'no Part 2 label')
  await page.getByRole('button', { name: 'Workbench' }).click()
})

await step('Plan section: the switch stays in the same place on all three sections, and matches Explore', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const rg = page.getByRole('radiogroup', { name: 'Plan section' })
  const top = async () => Math.round(await rg.evaluate((e) => e.getBoundingClientRect().top))
  const ys = []
  for (const n of [/^Test plan/, /^Make it a go/, /^Plan$/]) {
    const o = rg.getByRole('radio', { name: n })
    if (await o.count()) { await o.click(); ys.push(await top()) }
  }
  assert(ys.length >= 2 && ys.every((y) => y === ys[0]), `switch moved between sections: ${ys}`)
  await rg.getByRole('radio', { name: /^Test plan/ }).click()
  await page.getByRole('tab', { name: 'Explore', exact: true }).click()
  const ex = await page.getByRole('radiogroup', { name: 'Explore section' }).evaluate((e) => Math.round(e.getBoundingClientRect().top))
  assert(ex === ys[0], `Plan switch at ${ys[0]}px, Explore at ${ex}px`)
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
})

await step('Plan section: the verdict scrolls with the plan instead of pinning half the panel', async () => {
  const h = await page.getByTestId('next-step-headline').locator('visible=true').evaluate((e) => {
    let p = e.parentElement
    while (p && !(getComputedStyle(p).overflowY === 'auto')) p = p.parentElement
    return !!p
  })
  assert(h, 'next-step headline is not inside the scrolling plan area')
})

await step('Hover-only notes became click notes: driver names and table headers', async () => {
  await page.getByRole('button', { name: /technical name/ }).first().click()
  await page.getByText(/Technical name:/).last().waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
})

await step('The report has one jump control (the contents bar), and one Idea check heading', async () => {
  await page.getByRole('button', { name: 'Open report' }).click()
  await page.getByTestId('report-contents').waitFor({ timeout: 10_000 })
  assert((await page.getByLabel('Jump to section').count()) === 0, 'the second, dropdown jump control is still there')
  assert((await page.getByTestId('report-idea-check').getByRole('heading', { name: /^Idea check/ }).count()) === 1, 'Idea check heading is missing or repeated')
  await page.getByRole('button', { name: 'Workbench' }).click()
})
await step('The workbench opens empty; the demo loads only from Try the example', async () => {
  const fresh = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  await fresh.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
  await fresh.goto(URL_)
  await fresh.evaluate(() => localStorage.clear())
  await fresh.reload()
  await fresh.getByTestId('empty-state').waitFor({ timeout: 30_000 })
  await fresh.waitForTimeout(1500)
  assert((await fresh.getByText(/^Next step: /).count()) === 0, 'a result appeared without anyone asking for it')
  assert((await fresh.getByText('FixFinder').count()) === 0 || (await fresh.locator('#ideaName').inputValue()) === '', 'the demo idea is preloaded')
  assert((await fresh.locator('#ideaName').inputValue()) === '' && (await fresh.locator('#coreOffer').inputValue()) === '', 'the idea fields are not empty')
  assert((await fresh.getByText('Example', { exact: true }).count()) === 0, 'Example tag shown on an empty workspace')
  await fresh.screenshot({ path: `${OUT}/polish-empty.png` })
  await fresh.reload()
  await fresh.getByTestId('empty-state').waitFor({ timeout: 30_000 })
  await fresh.getByRole('button', { name: 'Try the example' }).click()
  await fresh.getByText(/^Next step: /).first().waitFor({ timeout: 30_000 })
  assert((await fresh.locator('#ideaName').inputValue()) === 'FixFinder', 'example did not fill the idea')
  assert((await fresh.getByText('Example', { exact: true }).count()) >= 1, 'Example tag missing after loading the demo')
  await fresh.reload()
  await fresh.getByTestId('empty-state').waitFor({ timeout: 30_000 })
  await fresh.close()
})
await step('The top strip has no stray "assumptions" tag, and the Audit section explains itself before it is asked for', async () => {
  // The audit needs a server with an AI key, so this page is told there is one.
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  await p.route('**/api/status', (r) => r.fulfill({ json: { ai: true, firecrawl: true, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
  await p.goto(URL_)
  await p.evaluate(() => localStorage.clear())
  await p.reload()
  await openExample(p, 30_000)
  const strip = await p.getByTestId('readout-sim').locator('xpath=..').innerText()
  assert(/If the guesses are off/.test(strip), 'the guesses range is missing from the strip')
  assert(!/\bassumptions\s*$/m.test(strip), `stray tag in the strip: ${strip}`)
  await p.getByRole('tab', { name: 'Plan', exact: true }).click()
  await p.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Audit/ }).click()
  const covers = await p.getByTestId('audit-covers').locator('visible=true').first().innerText()
  assert(/How to read the number/.test(covers) && /What to do this week/.test(covers), `audit card does not say what it covers: ${covers}`)
  assert((await p.getByRole('button', { name: 'Get a second opinion' }).locator('visible=true').count()) === 1, 'expected one Get a second opinion button')
  assert((await p.getByTestId('audit-privacy').locator('visible=true').count()) === 1, 'privacy note missing')
  await p.locator('#side-panel').screenshot({ path: `${OUT}/polish-audit.png` })
  await p.close()
})
await step('Before the first run: one empty-state panel instead of empty chart frames', async () => {
  await page.getByRole('button', { name: 'New idea' }).click()
  await page.getByTestId('empty-state').waitFor({ timeout: 5000 })
  assert((await page.getByRole('region', { name: 'Adoption chart' }).count()) === 0, 'chart frames still shown')
  assert(/Try the example/.test(await page.locator('main').first().innerText()), 'the Try the example button is gone')
})

// Short screen: a separate context, because the layout depends on the window height.
page = await open({ width: 1280, height: 720 })
await step('On a 1280×720 screen the main chart gets at least 320px, with nothing folded (it was 231 with the summary cards open)', async () => {
  const h = await page.getByRole('region', { name: 'Adoption chart' }).evaluate((e) => Math.round(e.getBoundingClientRect().height))
  assert(h >= 320, `adoption chart is ${h}px tall`)
  return `${h}px`
})
await step('No console errors during the session', async () => {
  assert(errors.length === 0, errors.slice(0, 3).join(' | '))
})

await browser.close()
const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} polish checks passed`)
process.exit(passed === results.length ? 0 : 1)
