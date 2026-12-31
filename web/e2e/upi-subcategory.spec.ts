import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn } from './helpers'

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const csvDate = today.split('-').reverse().join('/')

const upiRow = async (page: Page, text: string) => {
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill(text)
  await expect(async () => {
    await main.getByRole('button', { name: 'All', exact: true }).click()
    await expect(main.getByText('Nothing waiting for review')).toHaveCount(0, { timeout: 1000 })
  }).toPass()
  return main.getByRole('listitem').filter({ hasText: text }).filter({ has: page.getByRole('combobox', { name: 'Category', exact: true }) }).first()
}

test('a statement payment can get a subcategory in the review, or a new one added on the spot', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = [
    'Date,Description,Debit,Credit',
    `${csvDate},UPI/DR/775012349901/BLINKIT/YESB/blinkit@ybl/Grocery,315.00,`,
    `${csvDate},UPI/DR/775012349902/MURUGAN PROVISIONS STORE/HDFC/murugan@okhdfc/Payment,1240.00,`,
  ].join('\n')
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  const cards = review.getByTestId('review-cards')

  // A built-in one: milk from Blinkit.
  await cards.getByRole('button', { name: 'Change BLINKIT' }).click()
  const blinkit = cards.getByRole('group', { name: 'Subcategory for BLINKIT' })
  await blinkit.getByRole('button', { name: 'Milk & dairy' }).click()
  await expect(blinkit.getByRole('button', { name: 'Milk & dairy' })).toHaveAttribute('aria-pressed', 'true')

  // A new one, added right there.
  await cards.getByRole('button', { name: 'Change MURUGAN PROVISIONS STORE' }).click()
  const dmart = cards.getByRole('group', { name: 'Subcategory for MURUGAN PROVISIONS STORE' })
  await dmart.getByRole('button', { name: 'New' }).click()
  await dmart.getByLabel('New subcategory').fill('Monthly provisions')
  await dmart.getByRole('button', { name: 'Add' }).click()
  await expect(dmart.getByRole('button', { name: 'Monthly provisions' })).toHaveAttribute('aria-pressed', 'true')

  await review.getByRole('button', { name: /^Save 2 payments/ }).click()
  await expect(review).toBeHidden()

  const milk = await upiRow(page, 'BLINKIT')
  await expect(milk.getByRole('combobox', { name: 'Subcategory' }).locator('option:checked')).toHaveText('Milk & dairy')
  const provisions = await upiRow(page, 'MURUGAN')
  await expect(provisions.getByRole('combobox', { name: 'Subcategory' }).locator('option:checked')).toHaveText('Monthly provisions')
})

test('a payment row can add a new subcategory from its list', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  const row = await upiRow(page, 'ZOMATO')
  await row.getByRole('combobox', { name: 'Subcategory' }).selectOption({ label: '＋ New subcategory…' })
  await row.getByLabel('New subcategory').fill('Team lunches')
  await row.getByLabel('New subcategory').press('Enter')
  await expect(row.getByRole('combobox', { name: 'Subcategory' }).locator('option:checked')).toHaveText('Team lunches')
})
