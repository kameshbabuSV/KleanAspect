import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openPage, signIn } from './helpers'

const statement = fileURLToPath(new URL('./fixtures/upi-statement.csv', import.meta.url))

test.beforeEach(async ({ page }) => {
  // The statement is from December 2026: keep "this month" there.
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00'))
  await signIn(page)
})

test('bills use the same categories as the budget, Family support included', async ({ page }) => {
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: 'Add bill' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add a bill' })
  await form.getByLabel('Bill name').fill('Money to Amma & Appa')
  const category = form.getByRole('combobox', { name: 'Category', exact: true })
  // The old bill list (Mobile, Internet, Loan / EMI…) is gone: one list everywhere.
  await expect(category.locator('option', { hasText: 'Loan / EMI' })).toHaveCount(0)
  await category.selectOption({ label: 'Family support' })
  await form.getByRole('combobox', { name: 'Subcategory' }).selectOption({ label: 'Parents' })
  await form.getByRole('spinbutton', { name: /^Amount/ }).fill('15000')
  await form.getByRole('button', { name: 'Add bill' }).click()
  await expect(form).toBeHidden()

  await page.getByRole('button', { name: /^All bills/ }).click()
  await expect(page.getByRole('listitem').or(page.getByRole('row')).filter({ hasText: 'Money to Amma & Appa' }).first()).toContainText('Family support')

  // Editing keeps the choice.
  await page.getByRole('link', { name: 'Money to Amma & Appa' }).first().click()
  await expect(page.getByText('Family support').first()).toBeVisible()
})

test('UPI payments use the same list: Health replaces Medical / Pharmacy and Healthcare, and Family support counts in the budget', async ({ page }) => {
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  await page.locator('input[type=file]').setInputFiles(statement)
  const dialog = page.getByRole('dialog', { name: /^Review/ })
  const cards = dialog.getByTestId('review-cards')
  // Recognised by the pharmacy rule: shown as Health, the budget's name.
  await expect(cards.getByRole('listitem').filter({ hasText: 'APOLLO PHARMACY' })).toContainText('Health')
  const rajesh = cards.getByTestId('review-card').filter({ hasText: 'RAJESH KUMAR' })
  await rajesh.getByRole('button', { name: /Family support/ }).click()
  await rajesh.getByLabel('Remember for RAJESH KUMAR').check()
  await cards.getByTestId('review-card').filter({ hasText: 'AMAZON' }).getByRole('button', { name: /Shopping/ }).click()
  await dialog.getByRole('button', { name: /^Save \d+ payments/ }).click()
  await expect(dialog).toBeHidden()

  // The page's filter offers the one list, and no old UPI names.
  await page.getByRole('button', { name: /^All/ }).first().click()
  const filter = page.getByRole('combobox', { name: 'Category', exact: true }).first()
  const labels = await filter.locator('option').allTextContents()
  for (const old of ['Healthcare', 'Medical / Pharmacy', 'Bills & Utilities', 'Transfers / Excluded']) expect(labels).not.toContain(old)
  expect(labels).toContain('Health')
  await filter.selectOption({ label: 'Family support' })
  await expect(page.getByText('RAJESH KUMAR').first()).toBeVisible()
  await expect(page.getByText('ZOMATO')).toHaveCount(0)
  await filter.selectOption({ label: 'Health' })
  await expect(page.getByText('APOLLO PHARMACY').first()).toBeVisible()

  // The Monthly budget has the same row.
  await openPage(page, 'Monthly budget')
  await expect(page.getByText('Family support').first()).toBeVisible()
})
