import { expect, test, type Page } from '@playwright/test'
import { isPhone, signIn } from './helpers'

async function toPicker(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: /Kamesh (Admin|Member)$/ }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
}

test('forgot PIN: the account password lets you choose a new one, and the old one stops working', async ({ page }) => {
  await signIn(page)
  await toPicker(page)
  await page.getByRole('button', { name: /Kamesh/ }).first().click()
  await page.getByRole('button', { name: 'Forgot PIN?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your PIN' })).toBeVisible()

  // A wrong password is refused.
  await page.getByLabel(/^Account password/).fill('wrong')
  await page.getByLabel('PIN', { exact: true }).fill('9876')
  await page.getByLabel('Confirm PIN').fill('9876')
  await page.getByRole('button', { name: 'Save PIN and continue' }).click()
  await expect(page.getByText('That password is incorrect.')).toBeVisible()

  // The right one sets the new PIN and opens the profile.
  await page.getByLabel(/^Account password/).fill('admin')
  await page.getByRole('button', { name: 'Save PIN and continue' }).click()
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()

  // Old PIN no longer opens it; the new one does.
  await toPicker(page)
  await page.getByRole('button', { name: /Kamesh/ }).first().click()
  await page.keyboard.type('1234')
  await expect(page.getByText(/Wrong PIN/)).toBeVisible()
  await page.keyboard.type('9876')
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()
})
