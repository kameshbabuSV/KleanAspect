import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('a spend added by hand comes off its category and the month, and shows under its subcategory', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  const groceries = page.getByRole('button', { name: /Groceries/ }).first()
  const before = await groceries.textContent()

  await page.getByRole('button', { name: 'Add spend' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add spend' })
  await dialog.getByPlaceholder('0').fill('1234')
  await dialog.getByRole('radio', { name: /Groceries/ }).click()
  await dialog.getByRole('button', { name: 'Vegetables' }).click()
  await dialog.getByRole('button', { name: 'Add spend' }).click()
  await expect(dialog).toHaveCount(0)

  await expect(groceries).not.toHaveText(before ?? '')
  await groceries.click()
  await expect(page.getByText('Vegetables').first()).toBeVisible()
  await expect(page.getByText('₹1,234').first()).toBeVisible()
})

test('last month shows what was saved or overspent in each category', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByText(/saved on groceries|under plan on groceries|kept .* groceries/i)).toBeVisible()
  await expect(page.getByText(/over on food|more than planned on food/i)).toBeVisible()
})

test('a person without an income is counted at ₹0 and the plan can be changed', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Plan & income' }).click()
  await page.getByRole('button', { name: "Edit Lekhaa's salary" }).click()
  await page.getByRole('button', { name: 'No income' }).click()
  await expect(page.getByText('₹1,20,000 a month together')).toBeVisible()

  await page.getByLabel('Groceries plan').fill('12000')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('button', { name: 'Monthly report' })).toHaveAttribute('class', /border-brand-600/)
  await expect(page.getByRole('button', { name: /Groceries/ }).first()).toContainText('₹12,000')
})

test('the monthly report downloads as an Excel workbook named for the month', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Previous month' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export to Excel' }).click()])
  expect(download.suggestedFilename()).toMatch(/^KleanAspect - Monthly report - Household - \w+ \d{4}\.xlsx$/)
  // Everything that went out that month, in one file: the zip is stored uncompressed, so its XML reads as text.
  const text = readFileSync(await download.path()).toString('utf8')
  for (const sheet of ['Summary', 'All spends', 'Savings &amp; SIPs', 'Not spending']) expect(text).toContain(`name="${sheet}"`)
  expect(text).toContain('Money out this month')
  if (process.env.EXPORT_DIR) await download.saveAs(`${process.env.EXPORT_DIR}/${download.suggestedFilename()}`)
})

test('settings downloads everything as one Excel workbook', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Settings')
  await page.getByRole('button', { name: 'Excel' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Everything/ }).click()])
  expect(download.suggestedFilename()).toMatch(/^KleanAspect - .+ - All data - .+\.xlsx$/)
  if (process.env.EXPORT_DIR) await download.saveAs(`${process.env.EXPORT_DIR}/${download.suggestedFilename()}`)
})

test('the dashboard and the monthly budget show the same money left this month', async ({ page }) => {
  await signIn(page)
  const tile = page.locator('[data-tour="summary"] > div').filter({ hasText: 'Left this month' })
  const onDashboard = (await tile.locator('p.tabular').innerText()).trim()
  expect(onDashboard).toMatch(/₹/)
  await openPage(page, 'Monthly budget')
  const left = page.getByText('Left this month', { exact: true }).first().locator('xpath=../..').locator('p.tabular')
  await expect(left).toHaveText(onDashboard!)
  await expect(page.getByText(/Income − .* spent/).first()).toBeVisible()
})

test('a UPI payment that repeats a bill already paid is flagged and then counted once', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  const card = page.getByText(/may be counted twice/)
  await expect(card).toBeVisible()
  await expect(page.getByText('Water bill').first()).toBeVisible()
  const spent = page.getByText('Spent so far', { exact: true }).locator('xpath=../..').locator('p.tabular')
  const before = await spent.innerText()
  await page.getByRole('button', { name: 'Same payment' }).click()
  await expect(card).toHaveCount(0)
  await expect(spent).not.toHaveText(before ?? '')
})

test('a yearly plan is judged over 12 months, not one', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Plan & income' }).click()
  await expect(page.getByLabel('Education: how often')).toHaveValue('12')
  await expect(page.getByText(/≈ ₹8,000 a month/)).toBeVisible()
  await page.getByRole('button', { name: 'Monthly report' }).click()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByText(/under the education plan: ₹[\d,]+ of ₹96,000 a year/)).toBeVisible()
})

test('a bill paid every 2 months is planned per payment and judged over 2 months', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Plan & income' }).click()
  // Most lines stay monthly.
  await expect(page.getByLabel('Groceries: how often')).toHaveValue('1')
  await page.getByLabel('Bills & utilities plan').fill('4000')
  await page.getByLabel('Bills & utilities: how often').selectOption('2')
  await expect(page.getByText('≈ ₹2,000 a month')).toBeVisible()
  await expect(page.getByText(/Usually about ₹[\d,]+ every 2 months/)).toBeVisible()
  await page.getByRole('button', { name: 'Save plan' }).click()

  const row = page.getByRole('button', { name: /Bills & utilities/ }).first()
  await expect(row).toContainText(/Plan ₹4,000 every 2 months: ₹[\d,]+ used in the last 2 months/)
  await expect(row).toContainText(/this month/)

  // Saved as every 2 months.
  await page.getByRole('button', { name: 'Plan & income' }).click()
  await expect(page.getByLabel('Bills & utilities: how often')).toHaveValue('2')
})

test('a past month gets its own plan from its report, and this month keeps its plan', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  const thisMonthsGroceries = await page.getByRole('button', { name: /Groceries/ }).first().textContent()
  await page.getByRole('button', { name: 'Previous month' }).click()
  const monthName = (await page.getByRole('heading', { level: 2 }).first().textContent())!.split(' ')[0]
  await page.getByRole('link', { name: `Change plan for ${monthName}` }).click()
  await expect(page.getByText(new RegExp(`^Plan for ${monthName}`))).toBeVisible()
  await expect(page.getByText(/Only .* changes: .* keeps its own plan\./)).toBeVisible()
  await page.getByLabel('Groceries plan').fill('4321')
  await page.getByRole('button', { name: 'Save plan' }).click()

  // Back on that month's report, with its new plan.
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(monthName) })).toBeVisible()
  await expect(page.getByRole('button', { name: /Groceries/ }).first()).toContainText('₹4,321')
  await page.getByRole('button', { name: 'This month', exact: true }).click()
  await expect(page.getByRole('button', { name: /Groceries/ }).first()).toHaveText(thisMonthsGroceries!)
})

test('an export can be for one month: dated lists keep that month, the others come whole', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Settings')
  await page.getByRole('button', { name: 'Excel' }).click()
  const month = page.getByRole('combobox', { name: 'Month to export' })
  await expect(month.locator('option:checked')).toHaveText('All months')
  await month.selectOption({ index: 2 })
  const name = (await month.locator('option:checked').innerText()).trim()
  expect(name).toMatch(/^\w+ \d{4}$/)
  // Counts are for all months, so a month shows which lists come whole instead.
  await expect(page.getByRole('menuitem', { name: /^Bills/ })).toContainText('whole list')

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Everything/ }).click()])
  expect(download.suggestedFilename()).toContain(`All data - ${name}.xlsx`)
  if (process.env.EXPORT_DIR) await download.saveAs(`${process.env.EXPORT_DIR}/${download.suggestedFilename()}`)
  const text = readFileSync(await download.path()).toString('utf8')
  expect(text).toContain(`UPI payments · ${name}`)
  expect(text).toContain(`Fuel log · ${name}`)
  expect(text).toContain(`The whole list: it isn't by month (exported with ${name})`)

  // The menu keeps the month picked; back to all months.
  await page.getByRole('button', { name: 'Excel' }).click()
  await expect(month.locator('option:checked')).toHaveText(name)
  await month.selectOption({ label: 'All months' })
  const [all] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Everything/ }).click()])
  expect(all.suggestedFilename()).not.toContain(name)
  expect(readFileSync(await all.path()).toString('utf8')).not.toContain(`UPI payments · ${name}`)
})

test('a page’s export asks for the month too, even with one list', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Income')
  await page.getByRole('main').getByRole('button', { name: 'Export' }).click()
  const month = page.getByRole('combobox', { name: 'Month to export' })
  await month.selectOption({ index: 1 })
  const name = (await month.locator('option:checked').innerText()).trim()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Income' }).click()])
  expect(download.suggestedFilename()).toBe(`KleanAspect - Income - ${name}.xlsx`)
})
