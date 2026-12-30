import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openPage, signIn } from './helpers'

const statement = fileURLToPath(new URL('./fixtures/upi-statement.csv', import.meta.url))

async function importStatement(page: import('@playwright/test').Page) {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  await page.locator('input[type=file]').setInputFiles(statement)
  return page.getByRole('dialog', { name: /^Review/ })
}

test('an import opens as cards: repeat merchants share one card and one tap sets them all', async ({ page }) => {
  const dialog = await importStatement(page)
  const cards = dialog.getByTestId('review-cards')
  await expect(cards).toContainText('3 payments still need a category')
  const amazon = cards.getByTestId('review-card').filter({ hasText: 'AMAZON' })
  await expect(amazon).toContainText('2 payments')
  await expect(amazon).toContainText('₹3,899')
  await amazon.getByRole('button', { name: /Shopping/ }).click()
  await expect(amazon.getByRole('button', { name: /Shopping/ })).toHaveAttribute('aria-pressed', 'true')
  await amazon.getByLabel('Remember for AMAZON').check()

  const rajesh = cards.getByTestId('review-card').filter({ hasText: 'RAJESH KUMAR' })
  await rajesh.getByRole('button', { name: /Family support/ }).click()
  await expect(cards).toContainText('All sorted')
  // Recognised merchants are one line each, repeat ones counted.
  await expect(cards.getByRole('listitem').filter({ hasText: 'ZOMATO ×2' })).toContainText('Food & dining')

  await dialog.getByRole('button', { name: 'Save 10 payments' }).click()
  await expect(dialog).toBeHidden()
})

test('an import can be sorted one payment at a time', async ({ page }) => {
  const dialog = await importStatement(page)
  await dialog.getByRole('button', { name: 'One at a time' }).click()
  const step = dialog.getByTestId('review-step')
  // Only the payments without a category are asked about; recognised ones are already filled in.
  await expect(step).toContainText('1 of 3 to sort')
  await expect(step).toContainText('RAJESH KUMAR')
  await expect(step).toContainText('₹1,200')
  await step.getByRole('button', { name: /Family support/ }).click()

  // "Always use" fills in the merchant's other payment too, so it isn't asked again.
  await expect(step).toContainText('2 of 3 to sort')
  await expect(step).toContainText('AMAZON')
  await step.getByLabel('Always use for AMAZON').check()
  await step.getByRole('button', { name: /Shopping/ }).click()

  // Done: the short list, everything sorted.
  const list = dialog.getByTestId('review-list')
  await expect(list).toContainText('All sorted')
  await expect(list.getByRole('listitem').filter({ hasText: 'RAJESH KUMAR' })).toContainText('Family support')
  await expect(list.getByRole('listitem').filter({ hasText: 'AMAZON' })).toHaveCount(2)
  for (const row of await list.getByRole('listitem').filter({ hasText: 'AMAZON' }).all()) await expect(row).toContainText('Shopping')

  // Tap a row to change it, then leave one out.
  await list.getByRole('button', { name: /ZOMATO/ }).first().click()
  await dialog.getByTestId('review-step').getByRole('button', { name: /Groceries/ }).click()
  await expect(list.getByRole('listitem').filter({ hasText: 'ZOMATO' }).first()).toContainText('Groceries')
  await list.getByRole('checkbox', { name: 'Save BLINKIT' }).uncheck()

  await dialog.getByRole('button', { name: 'Save 9 payments' }).click()
  await expect(dialog).toBeHidden()
})

test('skipping leaves a payment to sort later, and "Don’t save" leaves it out', async ({ page }) => {
  const dialog = await importStatement(page)
  await dialog.getByRole('button', { name: 'One at a time' }).click()
  const step = dialog.getByTestId('review-step')
  await step.getByRole('button', { name: 'Skip for now' }).click()
  await step.getByRole('button', { name: 'Don’t save' }).click()
  await step.getByRole('button', { name: 'Don’t save' }).click()
  const list = dialog.getByTestId('review-list')
  await expect(list.getByRole('button', { name: 'Sort the 1 left, one at a time' })).toBeVisible()
  await expect(list.getByRole('checkbox', { name: 'Save AMAZON' }).first()).not.toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Save 8 payments' })).toBeVisible()
})

test('the import review has no table: cards by default, or one payment at a time', async ({ page }) => {
  const dialog = await importStatement(page)
  await expect(dialog.getByRole('table')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'All as cards' })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByTestId('review-card').filter({ hasText: 'AMAZON' }).getByRole('button', { name: /Shopping/ }).click()
  await dialog.getByRole('button', { name: 'One at a time' }).click()
  await expect(dialog.getByText('1 of 1 to sort')).toBeVisible()
})
