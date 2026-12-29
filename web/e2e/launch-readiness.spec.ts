import { expect, test } from '@playwright/test'
import { openPage, signIn, skipTour } from './helpers'

test('a passport keeps only the last 4 characters of its number; a policy number stays whole', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Documents')
  // The demo passport shows only its last 4.
  await expect(page.getByText('ends in 4567')).toBeVisible()

  await page.getByRole('button', { name: 'Add document' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Riya passport')
  await dialog.getByLabel('Type').selectOption('passport')
  await expect(dialog.getByText(/only the last 4 are kept/)).toBeVisible()
  await dialog.getByLabel('Last 4 characters').fill('M 9876 5432')
  await dialog.getByRole('button', { name: 'Add document' }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Riya passport' })
  await expect(row).toContainText('ends in 5432')
  await expect(row).not.toContainText('9876')

  await page.getByRole('button', { name: 'Add document' }).click()
  await dialog.getByLabel('Name').fill('Car warranty')
  await dialog.getByLabel('Type').selectOption('warranty')
  await dialog.getByLabel('Number', { exact: true }).fill('WR-2026/00881')
  await dialog.getByRole('button', { name: 'Add document' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Car warranty' })).toContainText('No. WR-2026/00881')
})

test('the reviewer login opens the sample household offline, and signing out leaves nothing behind', async ({ page }) => {
  const reviewerKeys = () =>
    page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => k.includes('a_reviewer')))

  await page.goto('/login')
  await page.getByLabel(/Username|Email/).fill('kleanaspectreviewer@gmail.com')
  await page.locator('input[autocomplete="current-password"]').fill('kleanaspect-reviewer@123')
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Two sample profiles, both with the demo PIN shown on the PIN screen.
  await expect(page.getByRole('button', { name: /User B/ })).toBeVisible()
  await page.getByRole('button', { name: /User A/ }).click()
  await expect(page.getByText('Demo PIN: 1234')).toBeVisible()
  await page.keyboard.type('1234')
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), User\b/ })).toBeVisible()
  await skipTour(page)
  expect(await reviewerKeys()).not.toHaveLength(0)

  // The sample's own names follow the profiles.
  await openPage(page, 'Documents')
  await expect(page.getByText('Passport — User A')).toBeVisible()
  await expect(page.getByText(/Kamesh|Lekhaa/)).toHaveCount(0)

  const menu = page.getByRole('button', { name: 'Open menu' })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('button', { name: /User A\s*Admin/ }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect(await reviewerKeys()).toHaveLength(0)
})
