import { openExample } from './helpers.mjs'
// Regenerates the screenshots in docs/ (README and docs/user-guide.md) from the HomeSwarm example run.
// Usage: node e2e/screenshots.mjs   (dev server must be running on :4740)
// AI and web calls are mocked, so the images are the same on every run.
import { chromium } from 'playwright-core'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const exe =
  process.env.CHROME_PATH ??
  ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)

const IDEA = {
  ideaName: 'HomeSwarm',
  targetUsers: 'Busy dual-income households in San Francisco apartments and houses who outsource cleaning and small chores',
  coreOffer: 'Book home-service robots like booking a ride: a self-driving van brings a swarm of robots from a nearby depot to clean, do laundry and handle small fixes, all managed in one booking portal on a monthly subscription',
  currentWorkaround: 'Hiring house cleaners and handymen through Handy, TaskRabbit, Thumbtack or word of mouth',
  region: 'San Francisco, California, USA',
}
const fact = (id, kind, claim, quote, suggestion) => ({ id, kind, claim, quote, url: `https://example.com/${id}`, title: `Source ${id}`, suggestion, status: 'pending' })
const EVIDENCE = {
  searchedAt: '2026-12-05T04:00:00.000Z',
  queries: ['q1', 'q2', 'q3'],
  readPages: false,
  dropped: 0,
  facts: [
    fact('F1', 'price', 'Home cleaning in San Francisco runs about $250 to $350 a month for weekly visits.', 'weekly cleaning averages $300 a month', { target: 'currentSpend', value: 300, note: 'What people pay today.' }),
    fact('F2', 'complaint', 'People complain that cleaners cancel or vary in quality.', 'cancelled twice this month', { target: 'sensitivity', driver: 'workaround_gap', value: 1.2, note: 'The workaround is unreliable.' }),
    fact('F3', 'competitor', 'Many cleaning marketplaces already serve the city.', 'dozens of local services', { target: 'sensitivity', driver: 'competitor_pressure', value: 1.3, note: 'Lots of competition.' }),
  ],
}

// A real gpt-6-luna audit of this HomeSwarm run, re-shaped into the sourced format (each item tagged with the part of the run it comes from).
// Regenerate it if the example run changes.
const AUDIT = JSON.parse(readFileSync(new URL('./fixtures/homeswarm-audit.json', import.meta.url), 'utf8'))

const browser = await chromium.launch({ executablePath: exe, headless: true })
const errors = []
async function open(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, ...opts })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('**/api/status', (r) => r.fulfill({ json: { ai: true, firecrawl: true, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))
  await page.route('**/api/evidence', (r) => r.fulfill({ json: EVIDENCE }))
  // An AI review with no adjustments: the page opens AI-assisted, then the shots switch to Baseline.
  await page.route('**/api/audit', (r) => r.fulfill({ json: AUDIT }))
  await page.route('**/api/ai-assist', (r) => r.fulfill({ json: { segmentAdjust: {}, rationale: {}, calls: 4, cap: 100 } }))
  await page.goto(URL_)
  await openExample(page, 30_000, { plain: true })
  await page.waitForTimeout(800)
  return page
}
const run = (page) => page.getByRole('button', { name: /^Run$/ })
async function runSim(page) {
  await run(page).click()
  // A Run press opens the plan when it finishes; go back to the inputs.
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: 30_000 })
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await page.getByText(/Running \d+%/).waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
  await run(page).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)
}
async function setup(page) {
  await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true }); await page.getByRole('radiogroup', { name: 'Run mode' }).getByRole('radio', { name: 'Baseline' }).click()
  for (const [id, v] of Object.entries(IDEA)) await page.locator(`#${id}`).fill(v)
  await page.getByRole('radiogroup', { name: 'Who pays' }).getByRole('radio', { name: 'Consumer' }).click()
  await page.getByRole('radiogroup', { name: 'How often the problem comes up' }).getByRole('radio', { name: 'Weekly' }).click()
  const price = page.getByLabel('Price (USD)', { exact: true })
  await price.fill('300')
  await price.blur()
  await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true })
  const spend = page.getByLabel('They pay today / month (USD, optional)')
  await spend.fill('300')
  await spend.blur()
  const trust = page.getByRole('checkbox', { name: 'Home access' })
  if (!(await trust.isChecked())) await trust.check()
  await runSim(page)
}
const shot = async (page, name, opts) => {
  await page.waitForTimeout(300)
  await page.screenshot({ path: `docs/${name}.png`, ...opts })
  console.log(`docs/${name}.png`)
}
/** Fail the script when a shot's subject is missing what the README says it shows. */
const check = (name, text, patterns) => {
  const miss = patterns.filter((p) => !p.test(text))
  if (miss.length) {
    console.log(`${name}: missing ${miss.join(', ')}\n${text.slice(0, 400)}`)
    process.exit(1)
  }
}
const scrollPanelTo = (page, locator) => locator.locator('visible=true').first().evaluate((el) => el.scrollIntoView({ block: 'start' }))

// Desktop
const page = await open({ width: 1440, height: 1000 })
// UI helpers: the right panel has Idea, Plan and Explore tabs; Customers, Assumptions and Ask sit under Explore.
const exploreTo = async (name) => {
  await page.getByRole('tab', { name: 'Explore', exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Explore section' }).getByRole('radio', { name: new RegExp(`^${name}`) }).click()
}
const simPct = (t) => { const m = t.match(/about\s+(\d+)\s+in 100\s+still using/); return m ? `${m[1]}%` : undefined }
await setup(page)
await scrollPanelTo(page, page.getByText('Market inputs', { exact: true }))
check('workbench', await page.locator('body').innerText(), [/Simulated: about/, /If the guesses are off/])
await shot(page, 'workbench')

// Price check
await page.getByRole('button', { name: /Check 7 prices|Re-check prices/ }).click()
await page.getByRole('table', { name: 'Price check' }).waitFor()
await scrollPanelTo(page, page.getByText('Not sure on price?'))
await shot(page, 'price-check')

// States + driver graph
await page.getByRole('group', { name: /^(New active|Where profiles) .* view$/ }).getByRole('button', { name: 'States' }).click()
await page.getByRole('group', { name: /^(What moves the result|How the drivers connect) view$/ }).getByRole('button', { name: 'Graph' }).click()
await page.getByRole('img', { name: 'Causal driver graph' }).waitFor()
await scrollPanelTo(page, page.locator('#ideaName'))
await shot(page, 'views')
await page.getByRole('group', { name: /^(New active|Where profiles) .* view$/ }).getByRole('button', { name: 'Net flow' }).click()
await page.getByRole('group', { name: /^(What moves the result|How the drivers connect) view$/ }).getByRole('button', { name: 'Impact', exact: true }).click()

// Market evidence: one fact used, the others pending. Captured as the panel alone.
await page.locator('details[aria-label="Check the market"]').evaluateAll((ds) => ds.forEach((d) => { d.open = true }))
await page.getByRole('button', { name: 'Find market evidence' }).click()
const ev = page.getByRole('region', { name: 'Market evidence' })
await ev.getByText('Source F1').waitFor()
await page.getByRole('button', { name: /^Use: Raise Workaround Gap/ }).click()
await scrollPanelTo(page, ev)
await shot(page, 'market-evidence', { clip: await ev.boundingBox().then((b) => ({ x: b.x - 8, y: b.y - 8, width: b.width + 16, height: b.height + 16 })) })

// Plan. Undo the fact first so the numbers match the README example.
await ev.getByRole('button', { name: /Undo/ }).first().click()
await runSim(page)
await page.waitForTimeout(800)
await page.getByRole('tab', { name: 'Plan', exact: true }).click()
await page.getByRole('tab', { name: 'Plan', exact: true }).click(); await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Test plan/ }).locator('visible=true').first().click()
await scrollPanelTo(page, page.getByText(/^This week and next/).first())
await shot(page, 'plan')

// Your next step, at the top of the Run Guide, captured as the card with its steps and count.
// The header ("Suggested next step · Keep going" and the decision) sits above the card, so the clip starts there.
const next = page.getByTestId('next-step').locator('visible=true').first()
const head = page.getByTestId('next-step-headline').locator('visible=true').first()
await scrollPanelTo(page, page.getByText(/^Suggested next step · /).locator('visible=true').first())
check('next-step', `${await head.innerText()}\n${await next.innerText()}`, [/Don.t build more/, /This week and next/, /On day 14, count/])
// The header is pinned and the card scrolls under it, so capture the panel column from the header
// to the end of the count lines, with the card scrolled to the top.
const hb = await page.getByText(/^Suggested next step · /).locator('visible=true').first().boundingBox()
const nsb = await next.boundingBox()
const countEnd = await next.getByLabel('What the count means').boundingBox()
const top = Math.max(0, hb.y - 10)
const panelX = nsb.x - 12
await shot(page, 'next-step', { clip: { x: panelX, y: top, width: 1440 - panelX, height: Math.min(1000, countEnd.y + countEnd.height + 12) - top } })

// What would change the action, captured as the block alone.
await page.getByRole('tab', { name: 'Plan', exact: true }).click(); await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Make it a go/ }).locator('visible=true').first().click()
// "What would make this a go?", the plain view, captured as the block alone.
const goBox = page.locator('[aria-label="What would make this a go"]').locator('visible=true').first()
await scrollPanelTo(page, goBox)
await shot(page, 'make-it-a-go', { clip: await goBox.boundingBox().then((b) => ({ x: b.x - 8, y: Math.max(0, b.y - 8), width: b.width + 16, height: b.height + 16 })) })
check('make-it-a-go', await goBox.innerText(), [/^What would make this a go\?/, /about 25 in 100/, /in 100 · /])
await page.getByTestId('try-details').locator('visible=true').first().evaluate((d) => (d.open = true))
const changes = page.locator('[aria-label="What would change the action"]').locator('visible=true').first()
console.log(`plan shot: "What would change" heading at y ${Math.round((await changes.boundingBox()).y)} of 1000`)
await scrollPanelTo(page, changes)
await shot(page, 'what-would-change', { clip: await changes.boundingBox().then((b) => ({ x: b.x - 8, y: Math.max(0, b.y - 8), width: b.width + 16, height: b.height + 16 })) })
check('what-would-change', await changes.innerText(), [/^What would change .Test as it is./, /The median is 19\.0%/, /gives .(Test a small build|Test as it is|Fix, then test|Narrow, then test|Just test).|No single change of price or channel/])

// What if from day 14: switch to the community channel partway through. Shows the dashed line on the chart,
// so the whole screen is captured. Cleared after.
const wi = page.getByRole('region', { name: 'What if from a later day' }).locator('visible=true').first()
await wi.getByLabel('What to change').selectOption('channel')
await wi.getByLabel('From day').selectOption('14')
await wi.getByRole('button', { name: 'Try' }).click()
const wiRes = page.getByTestId('what-if-result').locator('visible=true').first()
await wiRes.waitFor({ timeout: 15_000 })
check('what-if', await wiRes.innerText(), [/from day 14/, /across \d+ seeds/])
await scrollPanelTo(page, wi)
await shot(page, 'what-if')
await wiRes.getByRole('button', { name: 'Clear what-if' }).click()

// Customers tab with one customer's card open.
await exploreTo('Customers')
const custList = page.getByRole('list', { name: 'Customers' }).locator('visible=true').first()
await custList.waitFor()
// A customer who was pushed by contacts, so the card shows contact links.
const withContacts = await custList.locator('li[data-profile]').evaluateAll((lis) => lis.map((li) => li.dataset.profile))
let opened
for (const id of withContacts.slice(0, 40)) {
  await custList.locator(`li[data-profile="${id}"] > button`).click()
  const c = custList.locator(`li[data-profile="${id}"] [data-testid="customer-card"]`)
  if (await c.locator('p', { hasText: 'Contacts:' }).getByRole('button').count()) { opened = c; break }
  await custList.locator(`li[data-profile="${id}"] > button`).click()
}
if (!opened) { console.log('customers: no customer with contacts in the first 40'); process.exit(1) }
check('customers', await opened.innerText(), [/need for it/, /Rules weigh|base daily chance/])
await opened.evaluate((el) => el.scrollIntoView({ block: 'center' }))
await shot(page, 'customers')
await page.getByRole('tab', { name: 'Plan', exact: true }).click()

// Risk register at the top of the Assumptions tab, captured as the register alone. Back to the Run Guide after.
await exploreTo('Assumptions')
const register = page.getByTestId('risk-register').locator('visible=true').first()
await register.waitFor()
await scrollPanelTo(page, register)
check('risk-register', await register.innerText(), [/^Which assumptions matter most/, /Cheapest test:/, /rate down \d+\.\d% · rate up \d+\.\d%/])
// Cropped after the 4th row: the top rows are the point, and the full list made a very tall image.
const fourth = await register.locator('li').nth(3).boundingBox()
const regBox = await register.boundingBox()
await shot(page, 'risk-register', { clip: { x: regBox.x - 8, y: Math.max(0, regBox.y - 8), width: regBox.width + 16, height: fourth.y + fourth.height + 8 - Math.max(0, regBox.y - 8) } })
await page.getByRole('tab', { name: 'Plan', exact: true }).click()

// AI audit, captured as the card alone.
await page.getByRole('tab', { name: 'Plan', exact: true }).click(); await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Audit/ }).locator('visible=true').first().click()
await page.getByRole('button', { name: 'Get a second opinion' }).click()
const audit = page.getByRole('region', { name: 'AI audit' })
await audit.getByText('The bottom line').waitFor()
await scrollPanelTo(page, audit)
await shot(page, 'audit', { clip: await audit.boundingBox().then((b) => ({ x: b.x - 8, y: Math.max(0, b.y - 8), width: b.width + 16, height: Math.min(b.height + 16, 1000 - Math.max(0, b.y - 8)) })) })

// The action help opened from the summary strip. The height cap is lifted for the shot so all three
// parts (the actions, Reading the numbers and the note) fit in one image; in the app it scrolls.
await page.getByRole('button', { name: 'What the actions mean' }).first().click()
const help = page.getByRole('dialog', { name: 'What the actions mean' })
await help.waitFor()
await help.evaluate((el) => { el.style.maxHeight = 'none' })
await shot(page, 'action-help', { clip: await help.boundingBox().then((b) => ({ x: b.x - 12, y: b.y - 44, width: b.width + 24, height: b.height + 56 })) })
await page.keyboard.press('Escape')

// Report
await page.getByRole('button', { name: 'Open report' }).click()
await page.getByText(/Decision report/).first().waitFor()
check('report', await page.locator('article').first().innerText(), [/If the hand-set rates are/, /Which assumptions matter most/])
const tech = page.getByTestId('report-technical')
console.log(`report shot: technical part starts at y ${Math.round((await tech.boundingBox()).y)}`)
await shot(page, 'report')
// The printed PDF, so the plain first page and the page break before the technical part can be checked.
if (process.env.SHOT_PDF) {
  await page.emulateMedia({ media: 'print' })
  await page.pdf({ path: process.env.SHOT_PDF, format: 'A4', printBackground: true })
  await page.emulateMedia({ media: 'screen' })
}

// Charts-only layout, chosen from the layout switch in the top bar. Switched back afterwards.
await page.getByRole('button', { name: 'Workbench' }).click().catch(() => {})
await page.getByText(/^Next step: /).first().waitFor()
await page.getByRole('radio', { name: 'Charts only' }).click()
await shot(page, 'layout-charts')
await page.getByRole('radio', { name: 'Charts and panel' }).click()

// Compare runs: save the $300 run, then the same idea at $199/month, and compare them.
await page.getByRole('button', { name: 'Save run', exact: true }).click()
await page.waitForFunction(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]').length === 1)
await page.getByRole('tab', { name: 'Idea', exact: true }).click()
const price2 = page.getByLabel('Price (USD)', { exact: true })
await price2.fill('199')
await price2.blur()
await runSim(page)
await page.getByRole('button', { name: 'Save run', exact: true }).click()
await page.waitForFunction(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]').length === 2)
await page.getByRole('button', { name: /^Saved runs for / }).click()
await page.getByRole('button', { name: 'Compare runs' }).click()
const cmp = page.getByRole('dialog')
await cmp.getByText('What changed in the inputs').waitFor()
check('compare', await cmp.innerText(), [/Price/, /\$300\/month/, /\$199\/month/, /Day-30 active \(P50\)/])
await cmp.evaluate((el) => { el.style.maxHeight = 'none' })
const ctall = Math.ceil((await cmp.boundingBox()).height) + 80
await page.setViewportSize({ width: 1440, height: Math.max(1000, ctall) })
await page.waitForTimeout(400)
const cb = await cmp.boundingBox()
await shot(page, 'compare', { clip: { x: cb.x, y: Math.max(0, cb.y), width: cb.width, height: cb.height } })
await page.keyboard.press('Escape')
await page.setViewportSize({ width: 1440, height: 1000 })

// Pricing models: a Singapore marketplace charging a commission in SGD. Captured as the Market inputs box alone.
const pricing = await open({ width: 1440, height: 1000 })
await pricing.getByLabel('How you charge').selectOption('commission')
await pricing.getByLabel('Currency').selectOption('SGD')
for (const [label, v] of [['Fee %', '15'], ['Order value (SGD)', '80'], ['Orders / month', '2']]) {
  await pricing.getByLabel(label, { exact: true }).fill(v)
  await pricing.getByLabel(label, { exact: true }).blur()
}
await pricing.getByRole('button', { name: 'Check 7 prices' }).click()
await pricing.getByRole('table', { name: 'Price check' }).waitFor()
const box = pricing.locator('section', { has: pricing.getByText('Market inputs', { exact: true }) }).first()
await scrollPanelTo(pricing, box)
await shot(pricing, 'pricing-models', { clip: await box.boundingBox().then((b) => ({ x: b.x - 8, y: Math.max(0, b.y - 8), width: b.width + 16, height: Math.min(b.height + 16, 1000 - Math.max(0, b.y - 8)) })) })

// Phone
const phone = await open({ width: 393, height: 852 }, { hasTouch: true, isMobile: true })
await phone.getByRole('tab', { name: /Idea, data & guide/ }).click()
await setup(phone)
await phone.getByRole('tab', { name: /^Results/ }).click()
await shot(phone, 'mobile-results')
await phone.getByRole('tab', { name: /Idea, data & guide/ }).click()
await scrollPanelTo(phone, phone.getByText('Market inputs', { exact: true }))
await shot(phone, 'mobile-panel')

await browser.close()
if (errors.length) {
  console.log('page errors:', errors.slice(0, 3).join(' | '))
  process.exit(1)
}
