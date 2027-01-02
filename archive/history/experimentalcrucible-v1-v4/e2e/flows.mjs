import { openExample } from './helpers.mjs'
// End-to-end click-through of every user flow against the running dev server.
// Usage: npm run e2e            (dev server must be running on :4740)
//        E2E_URL=http://... npm run e2e
//        E2E_LIVE=1 npm run e2e   also run the seven steps that call OpenAI / Firecrawl (paid; off by default)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
// Offline by default, so a plain run never spends API calls. E2E_LIVE=1 adds the live steps.
const LIVE = process.env.E2E_LIVE === '1'
const OUT = '.shots/e2e'
mkdirSync(OUT, { recursive: true })

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const base = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
  for (const dir of ['chromium-1255', 'chromium-1234']) {
    const p = join(base, dir, 'chrome-win64', 'chrome.exe')
    if (existsSync(p)) return p
  }
  return undefined // fall back to playwright's own lookup
}

// The test idea: on-demand home-service robots, dispatched by self-driving vans, launching in San Francisco.
const IDEA = {
  ideaName: 'HomeSwarm',
  targetUsers: 'Busy dual-income households in San Francisco apartments and houses who outsource cleaning and small chores',
  coreOffer: 'Book home-service robots like booking a ride: a self-driving van brings a swarm of robots from a nearby depot to clean, do laundry and handle small fixes, all managed in one booking portal on a monthly subscription',
  currentWorkaround: 'Hiring house cleaners and handymen through Handy, TaskRabbit, Thumbtack or word of mouth',
  region: 'San Francisco, California, USA',
}
// A saved-runs menu entry: it starts with the idea name, as typed.
const NAME_RE = /^HomeSwarm /

const results = []
const consoleErrors = []

async function step(name, fn) {
  const t0 = Date.now()
  try {
    const note = await fn()
    results.push({ name, ok: true, ms: Date.now() - t0, note: note ?? '' })
    console.log(`PASS  ${name}${note ? `  (${note})` : ''}`)
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t0, note: String(e?.message ?? e).split('\n')[0] })
    console.log(`FAIL  ${name}  ${String(e?.message ?? e).split('\n').slice(0, process.env.E2E_VERBOSE ? 8 : 1).join(' | ')}`)
    await page.screenshot({ path: `${OUT}/fail-${results.length}.png` }).catch(() => {})
  }
}

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg)
}

const browser = await chromium.launch({ executablePath: chromePath(), headless: true })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await ctx.newPage()
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
page.on('pageerror', (e) => consoleErrors.push(String(e)))
// Without live calls, report no AI key so the page does not start an AI review on load.
if (!LIVE) await page.route('**/api/status', (r) => r.fulfill({ json: { ai: false, firecrawl: false, tokenRequired: false, aiCallCap: 100, guideCap: 20 } }))

const readout = () => page.locator('main').first().innerText()
const actionText = async () => (await page.getByText(/^Next step: /).first().innerText()).replace('Next step: ', '')
const p50Text = async () => simPct(await readout())
const waitIdle = () => page.getByRole('button', { name: /^Run$/ }).waitFor({ state: 'visible', timeout: 30_000 })
// A Run press opens the plan when the run finishes; go back to the inputs for the next step.
const afterRun = async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: 120_000 })
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
}
const runSim = async () => {
  await page.getByRole('button', { name: /^Run$/ }).click()
  await afterRun()
  await page.getByText(/Running \d+%/).waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
  await waitIdle()
}

/* ---------------------------------------------------------------- Flows */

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

await step('Page loads and the first run finishes', async () => {
  await page.goto(URL_)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await openExample(page, 30_000, { plain: true })
  let note = ''
  if (LIVE) {
    // With a key, the sample opens AI-assisted with the baseline shown beside it.
    await page.getByText(/^Baseline$/).first().waitFor({ timeout: 60_000 })
    note = ', opened AI-assisted with baseline'
    // The rest of this suite checks the baseline rules; the AI step switches back later.
    await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true }); await page.getByRole('radiogroup', { name: 'Run mode' }).getByRole('radio', { name: 'Baseline' }).click()
  }
  return `default sample: ${await actionText()}, P50 ${await p50Text()}${note}`
})

await step('Enter the marketplace idea and region', async () => {
  for (const [id, v] of Object.entries(IDEA)) {
    const f = page.locator(`#${id}`)
    await f.fill(v)
    assert((await f.inputValue()) === v, `${id} did not keep its value`)
  }
  assert((await page.locator('#region').inputValue()) === 'San Francisco, California, USA', 'region did not stick')
})

await step('Set market inputs: consumer, weekly, $199/month, pays $300 today, trust risk', async () => {
  await page.getByRole('radiogroup', { name: 'Who pays' }).getByRole('radio', { name: 'Consumer' }).click()
  await page.getByRole('radiogroup', { name: 'How often the problem comes up' }).getByRole('radio', { name: 'Weekly' }).click()
  const price = page.getByLabel('Price (USD)', { exact: true })
  await price.fill('199')
  await price.blur()
  await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true })
  const spend = page.getByLabel('They pay today / month (USD, optional)')
  await spend.fill('300')
  await spend.blur()
  const trust = page.getByRole('checkbox', { name: 'Home access' })
  if (!(await trust.isChecked())) await trust.check()
  assert((await price.inputValue()) === '199', 'price did not stick')
  assert(/compared with \$300\/month \(what they pay today\)/.test(await page.getByTestId('price-summary').innerText()), 'current spend not used as reference')
})

let chosenPrice
await step('Price check: compare 7 prices and use the best one', async () => {
  await page.getByRole('button', { name: 'Check 7 prices' }).click()
  const table = page.getByRole('table', { name: 'Price check' })
  await table.waitFor({ timeout: 10_000 })
  const rows = await table.locator('tbody tr').count()
  assert(rows >= 7, `expected 7+ prices, got ${rows}`)
  const best = await page.getByText(/^Highest simulated revenue:/).innerText()
  chosenPrice = best.match(/\$([\d.]+)/)?.[1]
  assert(chosenPrice, 'no best price shown')
  await page.screenshot({ path: `${OUT}/05-price-check.png` })
  if (chosenPrice !== '199') {
    await table
      .locator('tbody tr')
      .filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^${chosenPrice}$`) }) })
      .getByRole('button', { name: /^Set my price to/ })
      .click()
  }
  assert((await page.getByLabel('Price (USD)', { exact: true }).inputValue()) === chosenPrice, 'best price not applied')
  const summary = await table.locator('tbody tr').allInnerTexts()
  return `best $${chosenPrice}/mo · ` + summary.map((r) => r.replace(/\s+/g, ' ').replace(/ Set price$| yours/, '').trim()).join(' | ')
})

let baseP50
await step('Run Simulation with the new idea', async () => {
  await runSim()
  baseP50 = await p50Text()
  assert(baseP50, 'no P50 shown')
  await page.screenshot({ path: `${OUT}/01-run.png` })
  return `${await actionText()}, P50 ${baseP50}`
})

await step('Renaming the idea does not change the result', async () => {
  await page.locator('#ideaName').fill('HomeSwarm Pro')
  await runSim()
  const p = await p50Text()
  await page.locator('#ideaName').fill(IDEA.ideaName)
  await runSim()
  assert(p === baseP50, `P50 changed from ${baseP50} to ${p}`)
  return `still ${p}`
})

await step('Comparison with real launches moves with its answers, not the simulation', async () => {
  const card = page.getByTestId('reference-card')
  const before = await card.textContent()
  assert(/Idea check/.test(before) && /(Promising|Toss-up|Likely to struggle)/i.test(before), 'no idea check in the plan')
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  const fields = page.getByTestId('reference-fields')
  await fields.getByRole('radiogroup', { name: 'Does the fee cover the cost of serving each customer?' }).getByRole('radio', { name: 'Thin' }).click()
  await fields.getByRole('checkbox').check()
  assert(!(await page.getByText('The charts match these inputs.').isHidden()), 'reference answers marked the run out of date')
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const after = await card.innerText()
  assert(after !== before && /Holding it back: .*(thin margins|discounts)/.test(after), `card did not react: ${after.slice(0, 200)}`)
  assert((await p50Text()) === baseP50, 'reference answers changed the simulation')
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await fields.getByRole('button', { name: 'Clear' }).click()
  await fields.getByRole('checkbox').uncheck()
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const restored = await card.textContent()
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  assert(restored === before, `clearing the answers did not restore the card: ${JSON.stringify(before)} VS ${JSON.stringify(restored)}`)
  return after.match(/(Lower|Middle|Upper) third/)?.[0]
})

await step('Market inputs change the result (a 5× price lowers it)', async () => {
  const price = page.getByLabel('Price (USD)', { exact: true })
  const high = String(Number(chosenPrice) * 5)
  await price.fill(high)
  await price.blur()
  await runSim()
  const highP50 = await p50Text()
  await price.fill(chosenPrice)
  await price.blur()
  await runSim()
  assert(parseFloat(highP50) < parseFloat(baseP50), `$${high} gave ${highP50}, $${chosenPrice} gave ${baseP50}`)
  return `$${chosenPrice} → ${baseP50}, $${high} → ${highP50}`
})

await step('Empty region falls back to Global', async () => {
  await page.locator('#region').fill('')
  const ph = await page.locator('#region').getAttribute('placeholder')
  await page.locator('#region').fill(IDEA.region)
  assert(ph === 'Global', 'no Global placeholder')
})

await step('Sensitivity slider re-runs locally as a quick preview', async () => {
  await showRates()
  const slider = page.getByRole('slider', { name: 'Workaround Gap sensitivity' })
  await slider.focus()
  await page.keyboard.press('End') // 2.0×, a large enough change to show at 1-point precision
  await page.waitForTimeout(400)
  await page.getByText(/Running \d+%/).waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
  const p = await p50Text()
  // A slider run skips the slow checks, so it says so and can't be saved until Run.
  await page.getByText(/^Quick slider preview/).waitFor({ timeout: 5000 })
  assert(await page.getByRole('button', { name: 'Save run' }).first().isDisabled(), 'Save run enabled on a quick preview')
  await page.getByRole('button', { name: 'Reset all sensitivities' }).click()
  await page.waitForTimeout(400)
  await waitIdle()
  // Run brings back the full checks after the preview.
  await runSim()
  assert(!(await page.getByRole('button', { name: 'Save run' }).first().isDisabled()), 'Save run still disabled after Run')
  assert(p !== baseP50, 'P50 did not change after moving the slider')
  return `${baseP50} → ${p}`
})

await step('Chart views: States, Graph, Net flow, Impact', async () => {
  await page.getByRole('group', { name: /^(New active|Where profiles) .* view$/ }).getByRole('button', { name: 'States' }).click()
  await page.getByRole('group', { name: /^(What moves the result|How the drivers connect) view$/ }).getByRole('button', { name: 'Graph' }).click()
  const graph = page.getByRole('img', { name: 'Causal driver graph' })
  await graph.waitFor({ timeout: 5000 })
  const nodes = (await graph.locator('text').allTextContents()).map((t) => t.trim())
  assert(['Awareness', 'Trial', 'Activation', 'Paid', 'Retention'].every((x) => nodes.includes(x)), `graph outcomes missing: ${nodes.join(', ')}`)
  await page.screenshot({ path: `${OUT}/02-views.png` })
  await page.getByRole('group', { name: /^(New active|Where profiles) .* view$/ }).getByRole('button', { name: 'Net flow' }).click()
  await page.getByRole('group', { name: /^(What moves the result|How the drivers connect) view$/ }).getByRole('button', { name: 'Impact', exact: true }).click()
  // The toolbar button toggles the graph too.
  await page.getByRole('button', { name: 'Causal driver graph' }).first().click()
  await graph.waitFor({ timeout: 5000 })
  await page.getByRole('button', { name: 'Causal driver graph' }).first().click()
  await graph.waitFor({ state: 'detached', timeout: 5000 })
  return `graph shows ${nodes.length} labels`
})

await step('Command palette opens with Ctrl+K and runs a command', async () => {
  await page.keyboard.press('Control+k')
  const box = page.getByRole('combobox', { name: 'Command' })
  await box.waitFor({ timeout: 5000 })
  await box.fill('assumptions')
  await box.press('Enter')
  await page.getByTestId('risk-register').waitFor({ timeout: 5000 })
  // What to test first: at most three, each with why and how long, ordered by the register's own swings.
  const first = page.getByTestId('test-first').locator('visible=true').first()
  const firstText = await first.innerText({ timeout: 5000 })
  const items = await first.locator('li').allInnerTexts()
  assert(/^What to test first/.test(firstText) && items.length >= 1 && items.length <= 3, `test-first list: ${firstText}`)
  assert(items.every((x) => /(Moves|Can change the call to .+ and moves) day-30 active by up to \d+\.\d points\. The test takes about (a day|\d+ days)\./.test(x)), `test-first reasons: ${items.join(' | ')}`)
  const firstRate = items[0].split('.')[0]
  assert(!(await page.getByTestId('combination-check').count()), 'combination check still shown')
  // The full list starts closed under the ranked risks.
  assert(!(await page.getByRole('table', { name: 'Daily base rates' }).isVisible()), 'full list open by default')
  await page.locator('summary', { hasText: 'Every number the simulation uses' }).click()
  await page.getByRole('table', { name: 'Daily base rates' }).waitFor({ timeout: 5000 })
  const n = await page.getByText('Assumption', { exact: true }).count()
  assert(n >= 9, `only ${n} assumption tags`)
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  return `assumptions tab shows ${n} hand-set numbers; test first: ${firstRate}`
})

await step('Customers shows segment ranges', async () => {
  await exploreTo('Customers')
  await page.getByText('Core Urban').first().waitFor()
  assert(await page.getByRole('columnheader', { name: 'Range' }).isVisible(), 'no seed range column')
})

await step('Customer card: description, rule reasons and clickable contacts', async () => {
  const list = page.getByRole('list', { name: 'Customers' })
  await list.locator('li[data-profile] > button').first().click()
  const card = page.getByTestId('customer-card')
  await card.waitFor({ timeout: 3000 })
  const text = await card.innerText()
  assert(/need for it/.test(text), 'no plain description')
  assert(/Rules weigh|base daily chance/.test(text), 'no rule reason')
  const summary = await card.getByTestId('path-summary').innerText()
  assert(/On day 30: |for all 30 days/.test(summary), `no plain path summary: ${summary}`)
  assert(!(await card.getByRole('textbox').count()), 'card still has an ask box')
  const contact = card.locator('p', { hasText: 'Contacts:' }).getByRole('button').first()
  const id = (await contact.innerText()).replace(/×\d+$/, '')
  await contact.click()
  await page.locator(`li[data-profile="${id}"] [data-testid="customer-card"]`).waitFor({ timeout: 3000 })
  return `opened contact ${id}`
})

await step('What if from day 14: same first days, a dashed line, and who ended differently', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const sec = page.getByRole('region', { name: 'What if from a later day' })
  await page.getByRole('tab', { name: 'Plan', exact: true }).click(); await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Make it a go/ }).locator('visible=true').first().click(); await page.getByTestId('try-details').locator('visible=true').first().evaluate((d) => (d.open = true))
  await sec.waitFor({ timeout: 3000 })
  await sec.getByRole('combobox', { name: 'From day' }).selectOption('14')
  await sec.getByRole('button', { name: 'Try' }).click()
  const res = page.getByTestId('what-if-result')
  await res.waitFor({ timeout: 15_000 })
  const text = await res.innerText()
  assert(/from day 14/.test(text), `label: ${text.slice(0, 80)}`)
  assert(/across \d+ seeds/.test(text), 'no per-seed range')
  await page.getByText(/^What if: /).waitFor({ timeout: 3000 })
  const flip = res.getByRole('button', { name: /^P-\d{3}$/ }).first()
  if (await flip.count()) {
    const id = await flip.innerText()
    await flip.click()
    await page.getByRole('tab', { name: 'Explore', exact: true, selected: true }).waitFor({ timeout: 3000 })
    await page.locator(`li[data-profile="${id}"] [data-testid="customer-card"]`).waitFor({ timeout: 3000 })
    await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Clear what-if' }).click()
  return text.split('\n')[0].slice(0, 90)
})

const guideBox = () => page.getByRole('textbox', { name: 'Ask about this run' })
const answers = () => page.getByText(/^(AI answer from this run’s data|Exact lookup, no AI call|Not answered)/)
const askAndWait = async (q) => {
  await exploreTo('Ask')
  const before = await answers().count()
  await guideBox().fill(q)
  await guideBox().press('Enter')
  await page.waitForFunction(
    (n) => document.querySelectorAll('[aria-live="polite"] p.mt-1').length > n,
    before,
    { timeout: 45_000 },
  )
  const last = page.locator('[aria-live="polite"] > div.grid').last()
  return { text: await last.locator('p.whitespace-pre-wrap').last().innerText(), source: await last.locator('p.mt-1').innerText() }
}

await step('Run Guide: profile lookup is free and exact', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  await page.getByRole('tab', { name: 'Plan', exact: true }).click(); await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Test plan/ }).locator('visible=true').first().click()
  await page.getByText(/This week and next: test it with \d+ real people for 14 days/).first().waitFor({ timeout: 5000 })
  await page.screenshot({ path: `${OUT}/06-plan.png` })
  await exploreTo('Ask')
  const counter = await page.getByText(/AI questions left for this idea|No AI calls/).innerText()
  const a = await askAndWait('what happened to P-003?')
  assert(/^P-003 ·/.test(a.text), `unexpected answer: ${a.text.slice(0, 80)}`)
  assert(a.source.startsWith('Exact lookup'), `wrong source: ${a.source}`)
  assert((await page.getByText(/AI questions left for this idea|No AI calls/).innerText()) === counter, 'counter moved for a free lookup')
  return counter
})

if (LIVE) {
  let guideFirst
  await step('Run Guide: open question answered from run data (OpenAI, live)', async () => {
    const action = await actionText()
    const a = await askAndWait(`Why did this idea get ${action}, and which driver hurts it most?`)
    assert(a.source.startsWith('AI answer'), `source: ${a.source}; text: ${a.text.slice(0, 120)}`)
    assert(a.text.includes(action) && /\d/.test(a.text), `answer does not cite the run: ${a.text.slice(0, 160)}`)
    assert(await page.getByText(/19 of 20 AI questions left/).isVisible(), 'counter did not drop to 19')
    guideFirst = a.text
    const cited = await page.getByLabel('Run data cited').last().innerText().catch(() => '')
    return `${a.text.replace(/\s+/g, ' ').slice(0, 120)}… [cited: ${cited.replace(/\s+/g, ' ') || 'none'}]`
  })

  await step('Run Guide: follow-up keeps the conversation (OpenAI, live)', async () => {
    const a = await askAndWait('And what single test should I run next to check that?')
    assert(a.source.startsWith('AI answer'), `source: ${a.source}`)
    assert(a.text !== guideFirst, 'same answer repeated')
    return a.text.replace(/\s+/g, ' ').slice(0, 140) + '…'
  })

  await step('Run Guide: off-topic question is declined (OpenAI, live)', async () => {
    const a = await askAndWait('Write me a short poem about the ocean.')
    assert(/only|this run/i.test(a.text) && !/\bwaves?\b.*\bwaves?\b/i.test(a.text), `did not decline: ${a.text.slice(0, 160)}`)
    return a.text.replace(/\s+/g, ' ').slice(0, 120)
  })
}

await step('Run Guide: re-running marks older answers as stale', async () => {
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await runSim()
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  await exploreTo('Ask')
  await page.getByText(/from an earlier run, numbers may have changed/).first().waitFor({ timeout: 5000 })
  await page.screenshot({ path: `${OUT}/04-guide.png` })
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
})

await step('Customer Data mode with a JSON upload (PII stripped)', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({
    status: ['heard', 'trying', 'using', 'paying', 'stopped'][i % 5],
    region: 'SG',
    activeDaysLast30: (i * 7) % 31,
    featuresUsed: i % 3 ? ['quotes'] : ['quotes', 'booking', 'payment'],
    email: `owner${i}@example.com`,
  }))
  await page.locator('summary', { hasText: 'More market detail' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'customers.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rows)) })
  await page.getByText(/PII stripped/).waitFor({ timeout: 5000 })
  assert(await page.getByText(/Removed before simulation/).isVisible(), 'email field not reported as removed')
  await runSim()
  const p = await p50Text()
  await page.getByRole('button', { name: 'Remove customer data' }).click()
  await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true }); await page.getByRole('radiogroup', { name: 'Run mode' }).getByRole('radio', { name: 'Baseline' }).click()
  await runSim()
  return `with data P50 ${p}`
})

if (LIVE) {
  await step('Find market evidence (Firecrawl + OpenAI, live)', async () => {
    const before = await p50Text()
    await page.locator('details[aria-label="Check the market"]').evaluateAll((ds) => ds.forEach((d) => { d.open = true }))
    await page.getByRole('button', { name: 'Find market evidence' }).click()
    await page.getByText(/^\d+ of \d+ used$/).or(page.getByText(/^No quoted facts found/)).first().waitFor({ timeout: 90_000 })
    assert((await p50Text()) === before, 'result changed before any fact was accepted')
    const facts = await page.getByRole('list', { name: 'Market facts' }).getByRole('listitem').count().catch(() => 0)
    const offers = await page.getByRole('button', { name: /^Use: / }).count()
    return `${facts} quoted facts, ${offers} with an input change`
  })

  await step('AI-Assisted run (OpenAI, live, 4 calls)', async () => {
    await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true }); await page.getByRole('radiogroup', { name: 'Run mode' }).getByRole('radio', { name: /AI-Assisted/ }).click()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await afterRun()
    await page.getByText(/Uses the AI review you already have \(\d+ calls\)/).waitFor({ timeout: 90_000 })
    await waitIdle().catch(() => {})
    await page.getByText(/^Next step: /).first().waitFor()
    // The review note can show before the run ends (a review from an earlier step is reused), so wait for the Baseline item itself.
    await page.locator('main').getByText('Baseline', { exact: true }).first().waitFor({ timeout: 90_000 }).catch(() => {})
    const base = (await readout()).match(/Baseline\s+([\d.]+%)\s*\(AI ([+−-][\d.]+ pts)\)/)
    assert(base, 'baseline not shown next to the AI result')
    return `${await actionText()}, P50 ${await p50Text()}, baseline ${base[1]}, AI ${base[2]}`
  })
}

await step('Save run saves the run', async () => {
  const btn = page.getByRole('button', { name: 'Save run', exact: true })
  await btn.click()
  // Saved: the button turns off until the next result, with a title that says why.
  await page.waitForFunction(() => [...document.querySelectorAll('header button')].some((b) => b.textContent?.trim() === 'Save run' && b.disabled), null, { timeout: 5000 })
  assert((await btn.getAttribute('title')) === 'This run is already saved', `title: ${await btn.getAttribute('title')}`)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]'))
  assert(saved.length === 1, `expected 1 saved run, found ${saved.length}`)
  assert(saved[0].brief.region === IDEA.region, 'region not saved')
  assert(/^exp_[a-z0-9]+$/.test(saved[0].brief.experimentId ?? ''), `no experiment ID: ${saved[0].brief.experimentId}`)
  assert(saved[0].result.changes?.thresholds?.length > 0, 'saved run has no "what would change" data')
  assert(saved[0].passRule === undefined && saved[0].outcomes === undefined, 'saved run still carries a pass rule or results')
  return `saved ${saved[0].brief.ideaName} as ${saved[0].brief.experimentId}`
})

await step('Plan shows what would change the action', async () => {
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  await page.getByRole('tab', { name: 'Plan', exact: true }).click(); await page.getByRole('radiogroup', { name: 'Plan section' }).getByRole('radio', { name: /^Make it a go/ }).locator('visible=true').first().click(); await page.getByTestId('try-details').locator('visible=true').first().evaluate((d) => (d.open = true))
  const box = page.getByRole('region', { name: 'What would change the action' }).first()
  await box.waitFor({ timeout: 5000 })
  const text = await box.innerText()
  assert(/What would change .(Test a small build|Test as it is|Fix, then test|Narrow, then test|Just test)./.test(text), `heading missing: ${text.slice(0, 80)}`)
  assert(/median is|band is/.test(text), `no threshold line: ${text.slice(0, 160)}`)
  return text.split('\n')[1]?.slice(0, 90)
})

await step('A re-run after saving leaves the saved run unchanged', async () => {
  const before = (await page.evaluate(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]')))[0]
  await showRates()
  const slider = page.getByRole('slider', { name: 'Workaround Gap sensitivity' })
  await slider.focus()
  await page.keyboard.press('End')
  // The new result is not the saved run, so the button stays on until it is saved again (a slider preview stays off).
  await page.getByText(/Running \d+%/).waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
  await page.waitForFunction(() => [...document.querySelectorAll('header button')].some((b) => b.textContent?.trim() === 'Save run' && b.title !== 'This run is already saved'), null, { timeout: 30_000 })
  // Reopen the saved run from the idea menu.
  await page.getByRole('button', { name: /^Saved runs for / }).click()
  await page.getByRole('button', { name: NAME_RE }).last().click()
  await page.getByText(/^Next step: /).first().waitFor({ timeout: 10_000 })
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]'))
  assert(after.length === 1, `expected 1 saved run, found ${after.length}`)
  assert(after[0].result.final.p50 === before.result.final.p50, 'saved result changed')
  assert(after[0].createdAt === before.createdAt, 'save time changed')
  return `saved P50 ${(before.result.final.p50 * 100).toFixed(1)}% kept`
})

await step('Renaming a saved idea keeps its experiment ID', async () => {
  const before = (await page.evaluate(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]')))[0]
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await page.locator('#ideaName').fill(`${IDEA.ideaName} Pro`)
  // A new run is a new, unsaved run, so Save run saves a second one.
  await runSim()
  await page.getByRole('button', { name: 'Save run', exact: true }).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]').length === 2, null, { timeout: 5000 })
  const runs = await page.evaluate(() => JSON.parse(localStorage.getItem('cruciblefish.runs.v1') ?? '[]'))
  const renamed = runs.find((r) => r.brief.ideaName === `${IDEA.ideaName} Pro`)
  assert(renamed, `renamed run not saved; names: ${runs.map((r) => r.brief.ideaName).join(', ')}`)
  assert(renamed.brief.experimentId === before.brief.experimentId, `ID changed: ${before.brief.experimentId} → ${renamed.brief.experimentId}`)
  // Put the name back so the later steps find the run they expect.
  await page.locator('#ideaName').fill(IDEA.ideaName)
  return `${renamed.brief.ideaName} kept ${renamed.brief.experimentId}`
})

await step('Compare runs shows the two saved runs side by side', async () => {
  await page.getByRole('button', { name: /^Saved runs for / }).click()
  await page.getByRole('button', { name: 'Compare runs' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByText('What changed in the inputs').waitFor({ timeout: 5000 })
  const text = await dlg.innerText()
  // The second run renamed the idea, so the name is the input that differs, and both are one experiment.
  assert(/Idea\s+HomeSwarm\s+HomeSwarm Pro/.test(text), `renamed idea not listed as a change: ${text.slice(0, 400)}`)
  assert(!/different ideas/.test(text), 'same experiment shown as different ideas')
  for (const h of ['Day-30 active (P50)', 'Day-30 active share by customer group', 'Core Urban', 'Late Majority']) assert(text.includes(h), `missing "${h}"`)
  assert(!/Real results logged/.test(text), 'compare still counts logged results')
  const a0 = await dlg.getByLabel('Run A').inputValue()
  await dlg.getByRole('button', { name: 'Swap runs' }).click()
  assert((await dlg.getByLabel('Run B').inputValue()) === a0, 'swap did not swap')
  // Shown in time order anyway, with a note.
  await dlg.getByText('Shown in time order: the earlier run is Run A.').waitFor()
  await page.screenshot({ path: `${OUT}/compare.png` })
  await page.keyboard.press('Escape')
  await dlg.waitFor({ state: 'detached' })
  const persisted = await page.evaluate(() => navigator.storage.persisted())
  return `persistent storage ${persisted ? 'granted' : 'not granted (headless browsers usually refuse)'}`
})

await step('Saved run reloads from the idea menu after a page refresh', async () => {
  await page.reload()
  await page.getByText(/^Next step: /).first().waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: /^Saved runs for / }).click()
  await page.getByRole('button', { name: NAME_RE }).last().click()
  assert((await page.locator('#ideaName').inputValue()) === IDEA.ideaName, 'saved brief not restored')
  assert((await page.locator('#region').inputValue()) === IDEA.region, 'saved region not restored')
})

await step('Report opens with region, next steps and assumptions', async () => {
  await page.getByRole('button', { name: 'Open report' }).click()
  await page.getByText(/Decision report · HomeSwarm/).waitFor({ timeout: 10_000 })
  const body = await page.locator('article').innerText()
  assert(body.includes('San Francisco'), 'region missing from report')
  assert(/More tests to try/.test(body) && /Switch interview/.test(body), 'extra tests missing')
  assert(/Why it could work/.test(body) && /What holds it back/.test(body), 'plain-language reasons missing')
  assert(/This week and next: test it with \d+ real people for 14 days/.test(body) && /Go\./.test(body) && /Stop\./.test(body), 'test plan missing')
  assert(/Assumptions behind these numbers/.test(body), 'assumptions table missing')
  assert(!/Real outcomes|Test not started|Log result|Start test/.test(body), 'report still shows logging')
  assert(/What would change .(Test a small build|Test as it is|Fix, then test|Narrow, then test|Just test)./.test(body), '"what would change" missing from report')
  await page.screenshot({ path: `${OUT}/03-report.png`, fullPage: true })
})

await step('Report "See day" link zooms the workbench chart to that day', async () => {
  const link = page.getByRole('button', { name: /^See day \d+$/ }).first()
  if (!(await link.count())) {
    // No finding with a day in this run: go back the normal way.
    await page.getByRole('button', { name: 'Workbench' }).click()
    await page.getByText(/^Next step: /).first().waitFor()
    return 'no dated finding in this run'
  }
  const day = Number((await link.innerText()).match(/\d+/)[0])
  await link.click()
  await page.getByText(/^Next step: /).first().waitFor()
  const tickSel = page.locator('section[aria-label="Adoption chart"] svg text').filter({ hasText: /^D\d\d$/ })
  await tickSel.first().waitFor({ timeout: 5000 })
  const ticks = (await tickSel.allTextContents()).map((t) => t.trim())
  const days = ticks.map((t) => Number(t.slice(1)))
  assert(days.length && Math.min(...days) >= Math.max(0, day - 4) && Math.max(...days) <= Math.min(30, day + 4), `chart not zoomed to day ${day}: ticks ${ticks.join(' ')}`)
  await page.getByRole('button', { name: 'Reset zoom' }).first().click()
  return `zoomed to day ${day} (ticks ${ticks.join(' ')})`
})

await step('No console errors during the session', async () => {
  // 429s come from the server's own per-address rate limiter (RATE_LIMITS in server/handlers.ts)
  // when the suite is re-run inside its 10-minute window; the app shows them as a message, not a crash.
  const real = consoleErrors.filter((e) => !/favicon|Download the React DevTools|status of 429 \(Too Many Requests\)/.test(e))
  assert(real.length === 0, `${real.length} error(s): ${real.slice(0, 3).join(' | ')}`)
})

await browser.close()

const failed = results.filter((r) => !r.ok)
writeFileSync(`${OUT}/results.json`, JSON.stringify({ url: URL_, live: LIVE, results, consoleErrors }, null, 2))
console.log(`\n${results.length - failed.length}/${results.length} flows passed`)
process.exit(failed.length ? 1 : 0)
