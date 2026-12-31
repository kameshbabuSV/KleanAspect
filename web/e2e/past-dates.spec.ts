import { expect, test } from '@playwright/test'
import { addMonths } from '../src/lib/dates'
import { openPage, signIn } from './helpers'

// A new user catching up: bills and subscriptions added with a first date in the past.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const twoMonthsAgo = addMonths(today, -2)

test('a bill added with a first due date 2 months back gets those due dates, recorded as paid on each date', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: 'Add bill' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a bill' })
  await dialog.getByLabel('Name').fill('Car EMI catch-up')
  await dialog.getByRole('spinbutton', { name: /^Amount/ }).fill('5000')
  await dialog.getByLabel('First due date').fill(twoMonthsAgo)
  const paid = dialog.getByLabel(/Already paid the 2 due dates before today/)
  await expect(paid).toBeVisible()
  await expect(dialog.getByText(/This bill gets 2 past due dates/)).toBeVisible()
  await paid.check()
  await dialog.getByRole('button', { name: 'Add bill' }).click()

  await page.getByRole('link', { name: 'Car EMI catch-up' }).first().click()
  await page.getByRole('button', { name: 'Payment history' }).click()
  // Paid on their own due dates, not today.
  await expect(page.getByRole('row').filter({ hasText: '₹5,000' })).toHaveCount(2)
})

test('a past first due date left unticked shows as overdue', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: 'Add bill' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a bill' })
  await dialog.getByLabel('Name').fill('Old water bill')
  await dialog.getByRole('spinbutton', { name: /^Amount/ }).fill('700')
  await dialog.getByLabel('First due date').fill(twoMonthsAgo)
  await dialog.getByRole('button', { name: 'Add bill' }).click()
  await page.getByRole('link', { name: 'Old water bill' }).first().click()
  await expect(page.getByText('Overdue since')).toBeVisible()
})

test('a subscription added with a past renewal date records the renewals since and moves on', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Subscription Tracker')
  await page.getByRole('button', { name: 'Add subscription' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a subscription' })
  await dialog.getByLabel('Name').fill('Music catch-up')
  await dialog.getByLabel('Price per cycle').fill('199')
  await dialog.getByLabel('Next renewal date').fill(twoMonthsAgo)
  await dialog.getByLabel(/Already paid the 2 renewals before today/).check()
  await dialog.getByRole('button', { name: 'Add subscription' }).click()
  await page.getByRole('link', { name: 'Music catch-up' }).first().click()
  await expect(page.getByText('₹199').first()).toBeVisible()
})

test('a subscription renewing on the 31st comes back to the 31st after a 30-day month', async ({ page }) => {
  // The next month with 31 days followed by one with 30 (Mar, May, Aug or Oct).
  const [y, m] = today.split('-').map(Number)
  let year = y
  let month = m // 1-based; start looking from next month
  const days = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate()
  do {
    month++
    if (month > 12) {
      month = 1
      year++
    }
  } while (!(days(year, month) === 31 && days(year, month + 1) === 30))
  const first = `${year}-${String(month).padStart(2, '0')}-31`
  const name = (mm: number) => new Date(Date.UTC(year, mm - 1, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })

  await signIn(page)
  await openPage(page, 'Subscription Tracker')
  await page.getByRole('button', { name: 'Add subscription' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a subscription' })
  await dialog.getByLabel('Name').fill('Month-end club')
  await dialog.getByLabel('Price per cycle').fill('99')
  await dialog.getByLabel('Next renewal date').fill(first)
  await dialog.getByRole('button', { name: 'Add subscription' }).click()
  await page.getByRole('link', { name: 'Month-end club' }).first().click()

  const nextRenewal = page.getByRole('main').locator('div').filter({ has: page.getByText('Next renewal', { exact: true }) }).filter({ hasText: /\d{1,2} [A-Z][a-z]{2}/ }).last()
  await expect(nextRenewal).toContainText(`31 ${name(month)}`)
  for (const expected of [`30 ${name(month + 1)}`, `31 ${name(month + 2)}`]) {
    await page.getByRole('button', { name: 'Mark renewed' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Record renewal' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(nextRenewal).toContainText(expected)
  }
})
