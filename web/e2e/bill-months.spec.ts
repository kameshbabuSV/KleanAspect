import { expect, test, type Page } from '@playwright/test'
import { addDays, addMonths, formatMonth } from '../src/lib/dates'
import { openPage, signIn } from './helpers'

// MemberA is paid ₹25,000 every month; the statement calls the payment something else.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const tomorrow = addDays(today, 1)
const monthBefore = addMonths(tomorrow, -1)
const monthName = (iso: string) => formatMonth(`${iso.slice(0, 7)}-01`)
const csvDate = (iso: string) => iso.split('-').reverse().join('/')

async function addBill(page: Page, firstDue: string) {
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: 'Add bill' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a bill' })
  await dialog.getByLabel('Name').fill('MemberA')
  await dialog.getByRole('spinbutton', { name: /^Amount/ }).fill('25000')
  await dialog.getByLabel('First due date').fill(firstDue)
  await dialog.getByRole('button', { name: 'Add bill' }).click()
  await expect(dialog).toHaveCount(0)
}

async function importPayment(page: Page) {
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = `Date,Description,Debit,Credit\n${csvDate(today)},UPI/DR/995012349901/PAYMENTMONTH/SBIN/membera@oksbi/Salary day,25000.00,\n`
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  await review.getByRole('button', { name: /^Save 1 payment/ }).click()
  await expect(review).toBeHidden()
}

// The suggestion (not the payment's own row in the list below it).
const suggestionFor = (page: Page) => page.getByRole('listitem').filter({ hasText: 'PAYMENTMONTH' }).filter({ hasText: '→' })

test('paid a day before the due date, with only that month open: suggested for it, one tap', async ({ page }) => {
  await signIn(page)
  await addBill(page, tomorrow)
  await importPayment(page)
  const suggestion = suggestionFor(page)
  await expect(suggestion).toContainText('→ MemberA')
  await expect(suggestion).not.toContainText('for which month?')
  await suggestion.getByRole('button', { name: 'Mark paid' }).click()
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills/ }).click()
  await page.getByRole('link', { name: 'MemberA' }).first().click()
  await page.getByRole('button', { name: 'Payment history' }).click()
  await expect(page.getByRole('row').filter({ hasText: '₹25,000' })).toHaveCount(1)
})

test('paid a day before the due date with last month also unpaid: it asks which month, oldest first', async ({ page }) => {
  await signIn(page)
  await addBill(page, monthBefore)
  await importPayment(page)
  const suggestion = suggestionFor(page)
  await expect(suggestion).toContainText('for which month? 2 are unpaid')
  const months = suggestion.getByRole('group', { name: 'For which month of MemberA?' })
  await expect(months.getByRole('button').first()).toHaveText(`${monthName(monthBefore)} (oldest unpaid)`)
  // It was next month's, paid early with the salary: last month stays overdue.
  await months.getByRole('button', { name: monthName(tomorrow), exact: true }).click()
  await expect(suggestion).toHaveCount(0)
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills/ }).click()
  await page.getByRole('link', { name: 'MemberA' }).first().click()
  await expect(page.getByText('Overdue since')).toBeVisible()
})

test('picking by hand lists the months of a bill oldest first', async ({ page }) => {
  await signIn(page)
  await addBill(page, monthBefore)
  await importPayment(page)
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill('PAYMENTMONTH')
  await main.getByRole('button', { name: 'All', exact: true }).click()
  const row = main.getByRole('listitem').filter({ hasText: 'PAYMENTMONTH' }).filter({ has: page.getByRole('combobox', { name: 'Category', exact: true }) }).first()
  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'This paid a bill…' }).click()
  const pick = page.getByRole('dialog', { name: 'Which bill did this pay?' })
  const rows = pick.getByRole('button', { name: /MemberA/ })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('oldest unpaid')
  await rows.first().click()
  await expect(row.getByRole('link', { name: 'Paid · MemberA' })).toBeVisible()
})
