import { expect, test } from '@playwright/test'
import { openPage, signIn, skipTour } from './helpers'

test('a bill paid early counts as paid this month, and Household says it was for next month', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00'))
  await page.goto('/login')
  await page.getByLabel('Username').fill('new')
  await page.locator('input[autocomplete="current-password"]').fill('new')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('Your name').fill('Arun')
  await page.getByLabel('PIN', { exact: true }).fill('2468')
  await page.getByLabel('Confirm PIN').fill('2468')
  await page.getByRole('button', { name: 'Create profile' }).click()
  // Rent, due on the 5th: the first one is 5 January.
  const starter = page.getByRole('region', { name: 'Add your monthly bills' })
  await starter.getByRole('button', { name: 'Add Rent' }).click()
  await starter.getByLabel('Rent amount').fill('18000')
  await starter.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await skipTour(page)

  // Pay January's rent today.
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Rent' }).first().click()
  await page.getByRole('button', { name: /^(Mark as paid|Pay)$/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(dialog).toHaveCount(0)

  await openPage(page, 'Dashboard')
  const paid = page.locator('[data-tour="summary"] > div').filter({ hasText: 'Paid this month' })
  await expect(paid).toContainText('₹18,000')
  await expect(paid).toContainText('Incl. ₹18,000 paid early for January')
})

test('Household and the dashboard card say they count bills due this month', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00'))
  await signIn(page)
  await expect(page.getByText(/\d+ of \d+ due in December paid|Nothing due in December/)).toBeVisible()
  await openPage(page, 'Household')
  await expect(page.getByText('Still to pay in December')).toBeVisible()
  await expect(page.getByText('Paid of December’s bills')).toBeVisible()
})
