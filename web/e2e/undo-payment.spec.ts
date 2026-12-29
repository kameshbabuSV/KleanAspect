import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('a bill marked paid by mistake can be undone, and it is unpaid again', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  const paidTab = page.getByRole('button', { name: /^Paid \d+/ })
  const before = Number((await paidTab.textContent())!.match(/\d+/)![0])
  await paidTab.click()
  await page.getByRole('button', { name: 'Undo payment' }).first().click()
  const dialog = page.getByRole('dialog', { name: /Remove (this payment|these \d+ payments)\?/ })
  await expect(dialog.getByText('That due date goes back to unpaid.', { exact: false })).toBeVisible()
  await dialog.getByRole('button', { name: /Remove payments?/ }).click()
  await expect(page.getByRole('button', { name: new RegExp(`^Paid ${before - 1}`) })).toBeVisible()
})

test('a renewal recorded by mistake can be removed from its history', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Subscription Tracker')
  await page.getByRole('link', { name: 'Netflix' }).first().click()
  const charges = page.getByText(/\d+ charges recorded/)
  const before = Number((await charges.textContent())!.match(/\d+/)![0])
  await page.getByRole('button', { name: 'Payment actions' }).first().click()
  await page.getByRole('menuitem', { name: 'Remove payment' }).click()
  await page.getByRole('dialog', { name: 'Remove this payment?' }).getByRole('button', { name: 'Remove payment' }).click()
  await expect(page.getByText(`${before - 1} charges recorded`)).toBeVisible()
})

test('a bill says Pay only when it has the payee’s UPI ID, otherwise Mark as paid', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills/ }).click()
  await page.getByRole('link', { name: 'House rent' }).first().click()
  await expect(page.getByRole('button', { name: 'Pay', exact: true }).first()).toBeVisible()
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills/ }).click()
  await page.getByRole('link', { name: 'Broadband' }).first().click()
  await expect(page.getByRole('button', { name: 'Mark as paid' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pay', exact: true })).toHaveCount(0)
})
