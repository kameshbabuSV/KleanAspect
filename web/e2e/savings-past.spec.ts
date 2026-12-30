import { expect, test } from '@playwright/test'
import { addMonths, formatDateLong } from '../src/lib/dates'
import { openPage, signIn } from './helpers'

// Saving that began before the goal was added: it belongs to the months it was saved in, not today.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

async function newGoal(page: import('@playwright/test').Page, name: string) {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'New goal' }).click()
  const dialog = page.getByRole('dialog', { name: 'New savings goal' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByLabel('Target amount').fill('100000')
  await dialog.getByLabel('Planned each month').fill('10000')
  await dialog.getByLabel('Contribution day').selectOption('1')
  return dialog
}

test('an already-saved amount is a starting balance that can be spread over the past months it was saved in', async ({ page }) => {
  const dialog = await newGoal(page, 'House fund')
  await dialog.getByLabel('Already saved (optional)').fill('50000')
  await dialog.getByRole('button', { name: 'Create goal' }).click()

  const main = page.getByRole('main')
  await expect(main.getByText('Starting balance', { exact: true })).toBeVisible()

  await page.getByRole('listitem').filter({ hasText: 'Starting balance' }).getByRole('button', { name: /Actions for the entry on/ }).click()
  await page.getByRole('menuitem', { name: 'Spread over past months…' }).click()
  const spread = page.getByRole('dialog', { name: 'Spread over past months' })
  await expect(spread.getByLabel('Saved each month')).toHaveValue('10000')
  await expect(spread.getByTestId('spread-preview')).toContainText('5 months')
  await expect(spread.getByTestId('spread-preview')).toContainText('₹10,000 each month.')
  await spread.getByRole('button', { name: 'Spread it' }).click()

  await expect(main.getByText('Starting balance', { exact: true })).toHaveCount(0)
  const entries = page.getByRole('listitem').filter({ hasText: 'Contribution' }).filter({ hasText: '+₹10,000' })
  await expect(entries).toHaveCount(5)
  // Day 1 has always passed, so the latest falls this month and the earliest 4 months back.
  await expect(entries.filter({ hasText: formatDateLong(addMonths(today.slice(0, 8) + '01', -4)) })).toHaveCount(1)
})

test('a new goal started on the 1st three months back records a saving for each past month, this one included', async ({ page }) => {
  const dialog = await newGoal(page, 'Wedding fund')
  await dialog.getByRole('textbox', { name: /^Started on/ }).fill(addMonths(today.slice(0, 8) + '01', -3))
  const past = dialog.getByLabel(/Already saved the 4 monthly savings before today/)
  await expect(past).toBeVisible()
  await past.check()
  await dialog.getByRole('button', { name: 'Create goal' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Contribution' }).filter({ hasText: '+₹10,000' })).toHaveCount(4)
})

test('a goal on day 31 falls on the last day of shorter months', async ({ page }) => {
  const dialog = await newGoal(page, 'Month-end fund')
  await dialog.getByLabel('Contribution day').selectOption('31')
  await expect(dialog.getByText('In shorter months, the last day of the month.')).toBeVisible()
  const first = today.slice(0, 8) + '01'
  await dialog.getByRole('textbox', { name: /^Started on/ }).fill(addMonths(first, -2))
  await dialog.getByLabel(/^Already saved the \d+ monthly savings before today/).check()
  await dialog.getByRole('button', { name: 'Create goal' }).click()
  await expect(page.getByText('Planned contribution on the last day of each month.')).toBeVisible()
  // Each past month's saving is on that month's own last day (30th, 28th/29th…).
  for (const k of [-2, -1]) {
    const lastDay = addMonths(first, k, 31)
    await expect(page.getByRole('listitem').filter({ hasText: 'Contribution' }).filter({ hasText: formatDateLong(lastDay) })).toHaveCount(1)
  }
})
