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
