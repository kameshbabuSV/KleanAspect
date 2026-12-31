import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn } from './helpers'

// Dates as the statement writes them (dd/mm/yyyy), in India's time.
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const [y, m] = today.split('-').map(Number)
const lastMonth7 = `07/${String(m === 1 ? 12 : m - 1).padStart(2, '0')}/${m === 1 ? y - 1 : y}`
const csvToday = today.split('-').reverse().join('/')

const importCsv = async (page: Page, lines: string[]) => {
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = ['Date,Description,Debit,Credit', ...lines].join('\n')
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  return page.getByRole('dialog', { name: /^Review/ })
}

const upiRow = async (page: Page, text: string, monthsBack = 0) => {
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill(text)
  await main.getByRole('button', { name: 'All', exact: true }).click()
  // The first option is All months, then this month, then each month before.
  if (monthsBack) await main.getByRole('combobox', { name: 'Month' }).selectOption({ index: monthsBack + 1 })
  return main.getByRole('listitem').filter({ hasText: text }).filter({ has: page.getByRole('combobox', { name: 'Category', exact: true }) }).first()
}

test('a SIP on the statement is linked to the instalment already recorded, so it counts once', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  const review = await importCsv(page, [`${lastMonth7},UPI/DR/775012349981/GROWW/YESB/groww@ybl/SIP,5000.00,`])
  const savings = review.getByRole('region', { name: 'Savings instalments' })
  // Suggested: the auto-debit instalment of the same amount on that day (not the Design course, also ₹5,000 a month).
  const pick = savings.getByRole('combobox', { name: /^Savings goal for GROWW on / })
  await expect(pick.locator('option:checked')).toHaveText(/^Nifty 50 Index Fund · ₹5,000 on /)
  await review.getByRole('button', { name: 'Save 1 payment' }).click()
  await expect(review).toBeHidden()

  // Last month's payment: the list shows this month first.
  const row = await upiRow(page, 'GROWW', 1)
  await expect(row.getByText('Saved · Nifty 50 Index Fund')).toBeVisible()
  // The link can be undone from ⋯; the instalment stays recorded.
  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Not this savings instalment' }).click()
  await expect(row.getByText(/^Saved · /)).toHaveCount(0)
})

test('a payment can be recorded as a new instalment of a goal from its ⋯ menu', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  const review = await importCsv(page, [`${csvToday},UPI/DR/775012349982/MEENA TRAVELS ADVANCE/HDFC/meena@okhdfc/Payment,6000.00,`])
  await review.getByRole('button', { name: /^Save 1 payment/ }).click()
  await expect(review).toBeHidden()

  const row = await upiRow(page, 'MEENA')
  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'This was a savings instalment…' }).click()
  const pick = page.getByRole('dialog', { name: 'Which savings goal or SIP was this?' })
  await expect(pick).toContainText('₹6,000 to MEENA')
  await pick.getByRole('button', { name: /^Goa trip/ }).click()
  await expect(pick).toBeHidden()

  await expect(row.getByText('Saved · Goa trip')).toBeVisible()
  // Sorted as a SIP / investment now, so it isn't counted as spending.
  await expect(row.getByRole('combobox', { name: 'Category', exact: true }).locator('option:checked')).toHaveText('SIP / Investments')
  // And no longer offered as a bill payment.
  await row.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'This paid a bill…' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'This was a savings instalment…' })).toHaveCount(0)
})

test('a SIP payment no instalment stands for adds to the month’s savings, even with other instalments recorded', async ({ page }) => {
  await signIn(page)
  const putAside = async () => {
    await openPage(page, 'Monthly budget')
    await page.getByRole('button', { name: 'Previous month' }).click()
    const text = await page.getByText(/of it into savings & SIPs/).first().innerText()
    return Number(text.match(/₹([\d,]+) of it/)![1].replace(/,/g, ''))
  }
  const before = await putAside()
  await openPage(page, 'UPI Payments')
  const lastMonth20 = lastMonth7.replace(/^07/, '20')
  const review = await importCsv(page, [`${lastMonth20},UPI/DR/775012349983/KUVERA/YESB/kuvera@ybl/SIP,3333.00,`])
  // No instalment or goal of ₹3,333: nothing is suggested, and it counts by itself.
  await expect(review.getByRole('combobox', { name: /^Savings goal for KUVERA on / }).locator('option:checked')).toHaveText('Not linked to a goal')
  await review.getByRole('button', { name: 'Save 1 payment' }).click()
  await expect(review).toBeHidden()
  expect(await putAside()).toBe(before + 3333)
})
