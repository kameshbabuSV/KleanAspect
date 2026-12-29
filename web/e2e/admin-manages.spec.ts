import { expect, test } from '@playwright/test'
import { isPhone, openPage, signIn, skipTour } from './helpers'

test('the admin can delete a shared bill someone else owns, after being told whose it is', async ({ page }) => {
  await signIn(page) // Kamesh, the admin
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills/ }).click()
  const row = page.getByRole('row').filter({ hasText: 'Domestic help salary' })
  await row.getByRole('button', { name: 'More actions' }).click()
  const del = page.getByRole('menuitem', { name: 'Delete' })
  await expect(del).toBeEnabled()
  await del.click()
  const dialog = page.getByRole('dialog', { name: 'Delete Domestic help salary permanently?' })
  await expect(dialog.getByText('This is Lekhaa’s bill. Deleting it removes it for everyone in the household.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Domestic help salary' })).toHaveCount(0)
})

test('a member still cannot delete a bill the admin owns', async ({ page }) => {
  await signIn(page)
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: /Kamesh (Admin|Member)$/ }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
  await page.getByRole('button', { name: /Lekhaa/ }).first().click()
  await page.getByLabel('PIN', { exact: true }).fill('1357')
  await page.getByLabel('Confirm PIN').fill('1357')
  await page.getByRole('button', { name: 'Save PIN and continue' }).click()
  await skipTour(page)

  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills/ }).click()
  await page.getByRole('row').filter({ hasText: 'House rent' }).getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeDisabled()
})
