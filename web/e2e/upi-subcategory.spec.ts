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

test('payments grouped under one merchant can each get their own subcategory', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = [
    'Date,Description,Debit,Credit',
    `${csvDate},UPI/DR/775012349911/BLINKIT/YESB/blinkit@ybl/Grocery,223.00,`,
    `${csvDate},UPI/DR/775012349912/BLINKIT/YESB/blinkit@ybl/Grocery,487.00,`,
  ].join('\n')
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  const cards = review.getByTestId('review-cards')

  await cards.getByRole('button', { name: 'Change BLINKIT' }).click()
  // On the card, one pick sets both payments.
  await cards.getByRole('group', { name: 'Subcategory for BLINKIT', exact: true }).getByRole('button', { name: 'Milk & dairy' }).click()
  await cards.getByRole('button', { name: 'See the 2 payments' }).click()
  const payment = (amount: string) => cards.getByRole('listitem').filter({ hasText: amount }).filter({ has: page.getByRole('group', { name: /^Subcategory for BLINKIT on / }) }).last()
  const subOf = (amount: string) => payment(amount).getByRole('group', { name: /^Subcategory for BLINKIT on / })
  await expect(subOf('₹223').getByRole('button', { name: 'Milk & dairy' })).toHaveAttribute('aria-pressed', 'true')
  await expect(subOf('₹487').getByRole('button', { name: 'Milk & dairy' })).toHaveAttribute('aria-pressed', 'true')

  // Then each payment its own.
  await subOf('₹487').getByRole('button', { name: 'Vegetables' }).click()
  await expect(subOf('₹487').getByRole('button', { name: 'Vegetables' })).toHaveAttribute('aria-pressed', 'true')
  await expect(subOf('₹223').getByRole('button', { name: 'Milk & dairy' })).toHaveAttribute('aria-pressed', 'true')
  await expect(cards.getByRole('button', { name: /different subcategories/ })).toBeVisible()
  await expect(cards.getByRole('group', { name: 'Subcategory for BLINKIT', exact: true }).getByRole('button', { pressed: true })).toHaveCount(0)

  await review.getByRole('button', { name: /^Save 2 payments/ }).click()
  await expect(review).toBeHidden()
  await upiRow(page, 'BLINKIT')
  const saved = (amount: string) =>
    page.getByRole('main').getByRole('listitem').filter({ hasText: amount }).filter({ has: page.getByRole('combobox', { name: 'Subcategory' }) }).last().getByRole('combobox', { name: 'Subcategory' })
  await expect(saved('₹223').locator('option:checked')).toHaveText('Milk & dairy')
  await expect(saved('₹487').locator('option:checked')).toHaveText('Vegetables')
})

test('a SIP gets subcategories too, a new one can be deleted later, and an empty new box closes when you click away', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = ['Date,Description,Debit,Credit', `${csvDate},UPI/DR/775012349921/GROWW/YESB/groww@ybl/SIP,5000.00,`].join('\n')
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  await review.getByRole('button', { name: 'Change GROWW' }).click()
  const sip = review.getByTestId('review-cards').getByRole('group', { name: 'Subcategory for GROWW' })
  // Ready-made ones for investments.
  await expect(sip.getByRole('button', { name: 'Mutual fund' })).toBeVisible()

  // Changed your mind: clicking away from the empty box closes it.
  await sip.getByRole('button', { name: 'New' }).click()
  await expect(sip.getByLabel('New subcategory')).toBeFocused()
  await review.getByText(/^Review/).first().click()
  await expect(sip.getByLabel('New subcategory')).toHaveCount(0)
  await expect(sip.getByRole('button', { name: 'New' })).toBeVisible()

  await sip.getByRole('button', { name: 'New' }).click()
  await sip.getByLabel('New subcategory').fill('Index fund')
  await sip.getByRole('button', { name: 'Add' }).click()
  await expect(sip.getByRole('button', { name: 'Index fund' })).toHaveAttribute('aria-pressed', 'true')
  await review.getByRole('button', { name: /^Save 1 payment/ }).click()
  await expect(review).toBeHidden()

  const row = await upiRow(page, 'GROWW')
  await expect(row.getByRole('combobox', { name: 'Subcategory' }).locator('option:checked')).toHaveText('Index fund')

  // Deleted from the Subcategories tab: the payment stays a SIP, just without one.
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Subcategories', exact: true }).click()
  await page.getByRole('button', { name: /SIP \/ Investments \(not spending\)/ }).click()
  await expect(page.getByRole('button', { name: 'Delete Mutual fund' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Delete Index fund' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete “Index fund”?' })
  await expect(confirm).toContainText('1 payment is sorted under it')
  await confirm.getByRole('button', { name: 'Delete subcategory' }).click()
  await expect(page.getByText('Index fund')).toHaveCount(0)

  await openPage(page, 'UPI Payments')
  const after = await upiRow(page, 'GROWW')
  await expect(after.getByRole('combobox', { name: 'Category', exact: true }).locator('option:checked')).toHaveText('SIP / Investments')
  await expect(after.getByRole('combobox', { name: 'Subcategory' }).locator('option:checked')).toHaveText('SIP / Investments: subcategory…')
})
