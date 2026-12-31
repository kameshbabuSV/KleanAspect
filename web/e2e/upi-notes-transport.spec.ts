import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openPage, signIn } from './helpers'

const statement = fileURLToPath(new URL('./fixtures/upi-transport.csv', import.meta.url))

const upiRow = async (page: Page, merchant: string) => {
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill(merchant)
  await expect(async () => {
    await main.getByRole('button', { name: 'All', exact: true }).click()
    await expect(main.getByText('Nothing waiting for review')).toHaveCount(0, { timeout: 1000 })
  }).toPass()
  return main.getByRole('listitem').filter({ hasText: merchant }).filter({ has: page.getByRole('combobox', { name: 'Category', exact: true }) }).first()
}

test('fuel and transport are separate categories, and a payment can say what it was for', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  await page.locator('input[type=file]').setInputFiles(statement)
  const dialog = page.getByRole('dialog', { name: /^Review/ })
  const cards = dialog.getByTestId('review-cards')

  // Known merchants: a cab is Transport, a petrol pump is Fuel.
  await expect(cards.getByRole('listitem').filter({ hasText: 'UBER' })).toContainText('Transport')
  await expect(cards.getByRole('listitem').filter({ hasText: 'HP PETROL' })).toContainText('Fuel')

  // A payment with a category offers an optional note, with an example that fits it.
  await cards.getByRole('button', { name: 'Change MURUGAN CLINIC' }).click()
  const clinic = cards.getByTestId('review-card').filter({ hasText: 'MURUGAN CLINIC' })
  const note = clinic.getByRole('textbox', { name: 'What was this for?' })
  await expect(note).toHaveAttribute('placeholder', /ear check-up/)
  await note.fill('Ear check-up')
  await dialog.getByRole('button', { name: /^Save 3 payments/ }).click()
  await expect(dialog).toBeHidden()

  const visit = await upiRow(page, 'MURUGAN CLINIC')
  await expect(visit).toContainText('Ear check-up')

  // Any sorted payment can get a note later, from ⋯.
  const petrol = await upiRow(page, 'HP PETROL')
  await petrol.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Add a note' }).click()
  const box = petrol.getByRole('textbox', { name: 'What was this for?' })
  await expect(box).toHaveAttribute('placeholder', /petrol, puncture/)
  await box.fill('Full tank before the trip')
  await box.press('Enter')
  await expect(petrol.getByRole('button', { name: 'Full tank before the trip' })).toBeVisible()
})

test('adding a spend by hand offers Transport, and asks what it was for', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Add spend' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add spend' })
  await dialog.getByPlaceholder('0').fill('180')
  await dialog.getByRole('radio', { name: /Transport/ }).click()
  const note = dialog.getByLabel('What was it for?')
  await expect(note).toHaveAttribute('placeholder', /auto to the station/)
  await note.fill('Auto to the station')
  await dialog.getByRole('button', { name: 'Add spend' }).click()
  await expect(dialog).toHaveCount(0)
  // It counts under Transport, not Fuel & vehicle.
  await page.getByRole('button', { name: /^Transport ₹180/ }).click()
  await expect(page.getByRole('listitem').filter({ hasText: /AUTO STATION/ }).last()).toContainText('₹180')
})
