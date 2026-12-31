import { expect, test, type Page } from '@playwright/test'
import { addMonths } from '../src/lib/dates'
import { openPage, signIn } from './helpers'

// A bill belongs to the month it was due: last month's rent paid this month counts in last month.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const lastMonth1st = `${addMonths(today, -1).slice(0, 7)}-01`

/** The Monthly budget's "Spent" for this month or the one before. */
const spentOn = async (page: Page, monthsBack: 0 | 1) => {
  await openPage(page, 'Monthly budget')
  // The page keeps the month it was on: start from this month.
  const back = page.getByRole('button', { name: 'This month', exact: true })
  if (await back.isVisible()) await back.click()
  if (monthsBack) await page.getByRole('button', { name: 'Previous month' }).click()
  const tile = page.locator('div.p-4').filter({ has: page.getByText(/^Spent( so far)?$/) }).first()
  return Number((await tile.locator('p.tabular').innerText()).replace(/\D/g, ''))
}

test('last month’s bill paid this month counts in last month, and shows as unpaid there until it is', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: 'Add bill' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a bill' })
  await dialog.getByLabel('Name').fill('Flat rent to Meena')
  await dialog.getByRole('spinbutton', { name: /^Amount/ }).fill('25000')
  await dialog.getByLabel('First due date').fill(lastMonth1st)
  await dialog.getByRole('button', { name: 'Add bill' }).click()
  await expect(dialog).toBeHidden()

  // Unpaid, it belongs to last month: named there, not in this month's "still due".
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('note')).toContainText('bills is still unpaid')
  const lastBefore = await spentOn(page, 1)
  const thisBefore = await spentOn(page, 0)
  await expect(page.getByRole('note')).toContainText('overdue from earlier months')

  // Pay last month's rent today.
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Flat rent to Meena' }).first().click()
  await page.getByRole('button', { name: /^(Mark as paid|Pay)$/ }).first().click()
  const pay = page.getByRole('dialog')
  await pay.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(pay).toHaveCount(0)

  expect(await spentOn(page, 1)).toBe(lastBefore + 25000)
  expect(await spentOn(page, 0)).toBe(thisBefore)
})
