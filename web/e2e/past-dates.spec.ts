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
