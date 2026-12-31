import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn } from './helpers'

const todayISO = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const daysAgo = (n: number) => {
  const d = new Date(`${todayISO}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  const [y, m, day] = d.toISOString().slice(0, 10).split('-')
  return `${day}/${m}/${y}`
}

async function importRows(page: Page, rows: string[]) {
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = ['Date,Description,Debit,Credit', ...rows].join('\n')
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  await review.getByRole('button', { name: /^Save \d+ payment/ }).click()
  await expect(review).toBeHidden()
}

const upiRow = async (page: Page, text: string) => {
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill(text)
  await expect(async () => {
    await main.getByRole('button', { name: 'All', exact: true }).click()
    await expect(main.getByText('Nothing waiting for review')).toHaveCount(0, { timeout: 1000 })
  }).toPass()
  return main.getByRole('listitem').filter({ hasText: text }).filter({ has: page.getByRole('combobox', { name: 'Category', exact: true }) }).first()
}

test('a UPI payment with a name nobody recognises can be linked to its bill by hand, and the bill learns the payee', async ({ page }) => {
  await signIn(page)
  // Not the bill's amount and not its name, so nothing matches it by itself.
  await importRows(page, [`${daysAgo(2)},UPI/DR/935012349901/PAYMENTMONTH/SBIN/membera@oksbi/Monthly,14500.00,`])
  await openPage(page, 'UPI Payments')
  const row = await upiRow(page, 'PAYMENTMONTH')
  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'This paid a bill…' }).click()
  const pick = page.getByRole('dialog', { name: 'Which bill did this pay?' })
  await pick.getByPlaceholder('Search bills and subscriptions').fill('car loan')
  await pick.getByRole('button', { name: /Car loan EMI/ }).first().click()
  await expect(pick).toHaveCount(0)
  await expect(row.getByRole('link', { name: 'Paid · Car loan EMI' })).toBeVisible()

  // Marked paid in Bills & Payments too, and the bill (which had no UPI ID) now knows the payee's.
  await row.getByRole('link', { name: 'Paid · Car loan EMI' }).click()
  await expect(page.getByText('₹14,500').first()).toBeVisible()
  await page.getByRole('button', { name: /^(Edit|Edit bill)$/ }).first().click()
  await expect(page.getByRole('dialog').getByLabel('Payee UPI ID (optional)')).toHaveValue('membera@oksbi')
})

test('an exact big amount is suggested for its bill more than 5 days from the due date, whatever the statement calls it', async ({ page }) => {
  await signIn(page)
  // The rent is due in 5 days: paid 6 days early, with a name that isn't the bill's.
  await importRows(page, [`${daysAgo(1)},UPI/DR/935012349902/PAYMENTJAN/SBIN/someone@oksbi/Jan,15000.00,`])
  await openPage(page, 'UPI Payments')
  const suggestion = page.getByRole('listitem').filter({ hasText: 'PAYMENTJAN' }).filter({ hasText: '→ House rent' })
  await expect(suggestion).toBeVisible()
  await suggestion.getByRole('button', { name: 'Mark paid' }).click()
  const row = await upiRow(page, 'PAYMENTJAN')
  await expect(row.getByRole('link', { name: 'Paid · House rent' })).toBeVisible()
})
