import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const [y, m, d] = today.split('-')

test('a bill paid by UPI and imported later is linked on import, so it counts once', async ({ page }) => {
  await signIn(page)
  // The rent is paid in the app first…
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'House rent' }).first().click()
  await page.getByRole('button', { name: /^(Mark as paid|Pay|Pay rest|Mark rest paid)$/ }).first().click()
  const pay = page.getByRole('dialog')
  await pay.getByLabel('Amount paid').fill('15000')
  await pay.getByLabel('Paid on').fill(today)
  await pay.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(pay).toHaveCount(0)

  // …and the same money turns up on the UPI statement.
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = `Date,Description,Debit,Credit\n${d}/${m}/${y},UPI/DR/835012349901/RAMESH SHARMA/SBIN/rsharma@oksbi/Payment,15000.00,\n`
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  const already = review.getByRole('region', { name: 'Already marked paid' })
  await expect(already).toContainText('is the House rent payment')
  await expect(already.getByRole('checkbox')).toBeChecked()
  await review.getByRole('button', { name: /^Save 1 payment/ }).click()
  await expect(review).toBeHidden()

  // Nothing is left looking counted twice.
  await openPage(page, 'Monthly budget')
  await expect(page.getByText('RAMESH SHARMA')).toHaveCount(0)
})

test('paying a bill whose UPI payment is already imported links the two', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  // The electricity bill is unpaid in the demo, and its ₹2,140 BESCOM UPI payment is already imported.
  await page.getByRole('link', { name: 'Electricity' }).first().click()
  await page.getByRole('button', { name: /^(Mark as paid|Pay|Pay rest|Mark rest paid)$/ }).first().click()
  const pay = page.getByRole('dialog')
  const link = pay.getByLabel('Paid with an imported UPI payment?')
  await expect(link.locator('option:checked')).toHaveText(/₹2,140 to ELECTRICITY/)
  await pay.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(pay).toHaveCount(0)

  // The UPI page no longer offers it as an unpaid bill, and the budget doesn't see it twice.
  await openPage(page, 'UPI Payments')
  await expect(page.getByText(/₹2,140 to .*BESCOM/)).toHaveCount(0)
  await openPage(page, 'Monthly budget')
  await expect(page.getByText(/₹2,140 to ELECTRICITY/)).toHaveCount(0)
})
