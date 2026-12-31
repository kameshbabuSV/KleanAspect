import { expect, test } from '@playwright/test'
import { isPhone, openPage, signIn, skipTour } from './helpers'

test('add member explains both ways to join: own device or this same login', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Household')
  await page.getByRole('button', { name: 'Add member' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add a member' })
  await expect(dialog.getByText('With their own email', { exact: true })).toBeVisible()
  await expect(dialog.getByText("With this household's email", { exact: true })).toBeVisible()
  // The demo can't send invite links.
  await expect(dialog.getByText(/Available once you sign in with your own account/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Invite with a link' })).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Go to profiles' }).click()
  await expect(page.getByRole('button', { name: /Add member/ })).toBeVisible()
  await expect(page.getByText(/They sign in with this same email on any device/)).toBeVisible()
  // Invite links need a real account, so the demo shows no invite tile.
  await expect(page.getByRole('button', { name: /Invite a member/ })).toHaveCount(0)
})

test('relationship is picked from a list, or typed in with Custom', async ({ page }) => {
  await signIn(page)
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: /Kamesh (Admin|Member)$/ }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
  await page.getByRole('button', { name: /Add member/ }).click()
  await page.getByLabel('Your name').fill('Ravi')
  const relationship = page.getByLabel('Relationship', { exact: true })
  await expect(relationship).toHaveValue('Spouse')
  await expect(relationship.locator('option')).toContainText(['Father', 'Mother', 'Son', 'Daughter', 'Custom (type your own)'])
  await relationship.selectOption({ label: 'Custom (type your own)' })
  // Typing a word from the list on the way keeps the box open.
  await page.getByLabel('Relationship (custom)').fill('Sister')
  await page.getByLabel('Relationship (custom)').fill('Sister-in-law')
  await page.getByLabel('PIN', { exact: true }).fill('1357')
  await page.getByLabel('Confirm PIN').fill('1357')
  await page.getByRole('button', { name: 'Create profile' }).click()
  await skipTour(page)

  await openPage(page, 'Household')
  await expect(page.getByText('Sister-in-law').first()).toBeVisible()
})
