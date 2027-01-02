import { openExample } from './helpers.mjs'
// Screenshots and layout checks at common screen sizes.
// Usage: node e2e/responsive.mjs   (dev server must be running on :4740)
import { chromium, devices } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const URL_ = process.env.E2E_URL ?? 'http://localhost:4740'
const OUT = '.shots/responsive'
mkdirSync(OUT, { recursive: true })
const exe =
  process.env.CHROME_PATH ??
  ['chromium-1255', 'chromium-1234'].map((d) => join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', d, 'chrome-win64', 'chrome.exe')).find(existsSync)

const SIZES = [
  { name: 'phone-se', w: 375, h: 667, touch: true },
  { name: 'phone-15', w: 393, h: 852, touch: true },
  { name: 'phone-landscape', w: 852, h: 393, touch: true },
  { name: 'ipad-mini-portrait', w: 768, h: 1024, touch: true },
  { name: 'ipad-air-portrait', w: 820, h: 1180, touch: true },
  { name: 'ipad-pro-portrait', w: 1024, h: 1366, touch: true },
  { name: 'ipad-landscape', w: 1180, h: 820, touch: true },
  { name: 'ipad-pro-landscape', w: 1366, h: 1024, touch: true },
  { name: 'laptop-small', w: 1280, h: 720 },
  { name: 'laptop', w: 1440, h: 900 },
  { name: 'desktop', w: 1920, h: 1080 },
  { name: 'desktop-2k', w: 2560, h: 1440 },
]
const only = process.argv[2]

const browser = await chromium.launch({ executablePath: exe, headless: true })
const report = []
for (const s of SIZES.filter((x) => !only || x.name.includes(only))) {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, hasTouch: !!s.touch, isMobile: !!s.touch && s.w < 900, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(URL_)
  await openExample(page, 30_000)
  await page.waitForTimeout(600)
  const m = await page.evaluate(() => {
    const d = document.documentElement
    const vw = window.innerWidth
    // Elements wider than the screen, or cut off on the right.
    const offenders = []
    for (const el of document.querySelectorAll('button, a, input, h1, h2, span, p, label, svg')) {
      const r = el.getBoundingClientRect()
      if (r.width && r.right > vw + 1 && getComputedStyle(el).visibility !== 'hidden') {
        offenders.push(`${el.tagName.toLowerCase()}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}`)
      }
    }
    // Tap targets under 24px on buttons the user must hit.
    const small = [...document.querySelectorAll('button, [role=radio], [role=tab], input[type=checkbox]')].filter((el) => {
      // A checkbox inside its label is tapped through the whole label row.
      const r = (el.matches('input[type=checkbox]') && el.closest('label')) ? el.closest('label').getBoundingClientRect() : el.getBoundingClientRect()
      return r.width > 0 && r.right <= vw && (r.height < 24 || r.width < 24)
    }).length
    return { scrollW: d.scrollWidth, vw, scrollH: d.scrollHeight, vh: window.innerHeight, offenders: [...new Set(offenders)].slice(0, 8), offCount: offenders.length, small }
  })
  await page.screenshot({ path: `${OUT}/${s.name}.png` })
  const extra = []
  if (s.w < 1024) {
    // Small screens: the side panel lives behind a tab.
    await page.getByRole('tab', { name: /Idea, data & guide/ }).click()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${OUT}/${s.name}-panel.png` })
    await page.getByRole('tab', { name: 'Plan', exact: true }).click()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${OUT}/${s.name}-guide.png` })
    await page.getByRole('tab', { name: /^Results/ }).click()
  }
  if (['phone-15', 'ipad-mini-portrait', 'laptop-small'].includes(s.name)) {
    // The command palette is a dialog every size can open without saving anything.
    await page.keyboard.press('Control+K')
    await page.getByRole('dialog').waitFor()
    await page.waitForTimeout(300)
    const dlg = await page.getByRole('dialog').boundingBox()
    if (dlg && (dlg.x < 0 || dlg.x + dlg.width > s.w + 1)) extra.push(`dialog off-screen x=${dlg.x} w=${dlg.width}`)
    await page.screenshot({ path: `${OUT}/${s.name}-dialog.png` })
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Open report' }).click()
    await page.getByText(/Decision report/).waitFor()
    await page.waitForTimeout(300)
    const rw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    const inner = await page.evaluate(() => {
      const sc = document.querySelector('.overflow-y-auto')
      return sc ? sc.scrollWidth - sc.clientWidth : 0
    })
    if (rw > 0 || inner > 0) extra.push(`report overflow ${Math.max(rw, inner)}px`)
    await page.screenshot({ path: `${OUT}/${s.name}-report.png` })
  }
  if (extra.length) errors.push(...extra)
  report.push({ size: `${s.name} ${s.w}×${s.h}`, horizOverflow: m.scrollW - m.vw, offScreen: m.offCount, smallTargets: m.small, sample: [m.offenders.join(' | '), ...errors].filter(Boolean).join(' | '), errors: errors.length })
  await ctx.close()
}
await browser.close()
for (const r of report) console.log(`${r.size.padEnd(32)} overflow ${String(r.horizOverflow).padStart(5)}px  off-screen ${String(r.offScreen).padStart(3)}  small taps ${String(r.smallTargets).padStart(3)}  errors ${r.errors}${r.sample ? `\n     ${r.sample}` : ''}`)
