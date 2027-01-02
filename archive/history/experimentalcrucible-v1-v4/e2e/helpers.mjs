// The workbench opens empty. Tests that want the FixFinder demo press "Try the example", as a person would.
//
// The demo has every input filled in (SGD commission, key questions, providers, costs). Suites that test the
// form itself start from the basics instead: pass { plain: true } to set it back to a US$15/month subscription
// with no key questions answered, no providers and no costs, through the same controls a person would use.
export async function openExample(page, timeout = 30_000, { plain = false } = {}) {
  const btn = page.getByRole('button', { name: 'Try the example' })
  await btn.waitFor({ timeout })
  await btn.click()
  await page.getByText(/^Next step: /).first().waitFor({ timeout })
  if (plain) await toPlain(page, timeout)
}

async function toPlain(page, timeout) {
  // Under 1024px the Idea tab sits in a second pane that has to be opened first.
  const pane = page.getByRole('tab', { name: /Idea, data & guide/ })
  if (await pane.isVisible()) await pane.click()
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await page.getByLabel('How you charge').selectOption('subscription')
  await page.getByLabel('Currency').selectOption('USD')
  const price = page.getByLabel('Price (USD)', { exact: true })
  await price.fill('15')
  await price.blur()
  await page.locator('details', { has: page.locator('summary', { hasText: 'More market detail' }) }).first().evaluate((d) => { d.open = true })
  const spend = page.getByLabel(/They pay today \/ month/)
  await spend.fill('')
  await spend.blur()
  const money = page.getByRole('checkbox', { name: 'Money' })
  if (await money.isChecked()) await money.uncheck()
  const supply = page.getByRole('checkbox', { name: /Two-sided/ })
  if (await supply.isChecked()) await supply.uncheck()
  const sub = page.getByRole('checkbox', { name: /relies on discounts/ })
  if (await sub.isChecked()) await sub.uncheck()
  for (let i = 0; i < 12 && (await page.getByRole('button', { name: 'Clear', exact: true }).count()); i++) await page.getByRole('button', { name: 'Clear', exact: true }).first().click()
  // The costs are in the Plan tab's pass-mark editor.
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  const ed = page.getByTestId('pass-rule-editor')
  if (!(await ed.evaluate((d) => d.open))) await ed.locator('summary').click()
  const cost = ed.getByLabel(/Cost to reach one person/)
  await cost.fill('0')
  await cost.blur()
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await page.getByRole('tab', { name: 'Plan', exact: true, selected: true }).waitFor({ timeout: Math.max(timeout, 60_000) })
  await page.getByRole('tab', { name: 'Idea', exact: true }).click()
}
