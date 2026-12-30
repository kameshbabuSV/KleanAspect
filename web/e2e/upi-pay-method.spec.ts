import { expect, test } from '@playwright/test'
import { openPage, skipTour } from './helpers'

test('a bill with a payee UPI ID is paid by UPI unless you pick another method', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00'))
  await page.goto('/login')
  await page.getByLabel('Username').fill('new')
  await page.locator('input[autocomplete="current-password"]').fill('new')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('Your name').fill('Arun')
  await page.getByLabel('PIN', { exact: true }).fill('2468')
  await page.getByLabel('Confirm PIN').fill('2468')
  await page.getByRole('button', { name: 'Create profile' }).click()
  const starter = page.getByRole('region', { name: 'Add your monthly bills' })
  await starter.getByRole('button', { name: 'Add Rent' }).click()
  await starter.getByLabel('Rent amount').fill('18000')
  await starter.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await skipTour(page)

  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Rent' }).first().click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Rent' })
  await expect(edit.getByLabel('Payment method (optional)')).toHaveValue('')
  await edit.getByLabel('Payee UPI ID (optional)').fill('owner.house@oksbi')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toHaveCount(0)
  // Saved with a UPI ID and no method: the method is UPI.
  await expect(page.getByText('Payment method', { exact: true }).locator('xpath=../..')).toContainText('UPI')

  await page.getByRole('button', { name: /^(Mark as paid|Pay)$/ }).first().click()
  const pay = page.getByRole('dialog')
  await expect(pay.getByLabel('Payment method')).toHaveValue('upi')
  await pay.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(pay).toHaveCount(0)
})
