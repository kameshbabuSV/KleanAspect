import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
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
  await rajesh.getByRole('button', { name: /Personal/ }).click()
  await expect(cards).toContainText('All sorted')
  // Recognised merchants are one line each, repeat ones counted.
  await expect(cards.getByRole('listitem').filter({ hasText: 'ZOMATO ×2' })).toContainText('Food & Dining')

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
  await step.getByRole('button', { name: /Personal/ }).click()

  // "Always use" fills in the merchant's other payment too, so it isn't asked again.
  await expect(step).toContainText('2 of 3 to sort')
  await expect(step).toContainText('AMAZON')
  await step.getByLabel('Always use for AMAZON').check()
  await step.getByRole('button', { name: /Shopping/ }).click()

  // Done: the short list, everything sorted.
  const list = dialog.getByTestId('review-list')
  await expect(list).toContainText('All sorted')
  await expect(list.getByRole('listitem').filter({ hasText: 'RAJESH KUMAR' })).toContainText('Personal')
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

test('money received has a list of its own, apart from payments already in the app', async ({ page }) => {
  const dialog = await importStatement(page)
  const received = dialog.getByRole('region', { name: 'Money received' })
  await expect(received).toContainText('Money received (1)')
  await expect(received).toContainText('ANAND S')
  await expect(received).toContainText('+₹500')
  await expect(dialog.getByRole('region', { name: 'Already in the app' })).toHaveCount(0)
  await expect(dialog.getByText(/Not counted as spending/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Save 10 payments' }).click()
  await expect(dialog).toBeHidden()

  // The same statement again: every row is already in the app, and none is ticked.
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  await page.locator('input[type=file]').setInputFiles(statement)
  const again = page.getByRole('dialog', { name: /^Review/ })
  const already = again.getByRole('region', { name: 'Already in the app' })
  await expect(already).toContainText('Already in the app (10)')
  await expect(already).toContainText('aren’t counted twice')
  await expect(already.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(again.getByRole('region', { name: 'Money received' })).toHaveCount(0)
})

for (const withRefs of [true, false])
  test(`a SIP debited twice for the same amount on one day is two payments, ${withRefs ? 'with' : 'without'} UPI references`, async ({ page }) => {
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-').reverse().join('/')
    // The reference in a column of its own, as UPI apps print it: the description is the same for both ₹800 rows.
    const row = (n: number, amount: string) => `${day},ABC MUTUAL FUND SIP AUTODEBIT,${withRefs ? `77501234995${n}` : ''},${amount},`
    const csv = Buffer.from(['Date,Description,UPI Ref No,Debit,Credit', row(1, '800.00'), row(2, '1200.00'), row(3, '800.00')].join('\n'))
    await signIn(page)
    await openPage(page, 'UPI Payments')
    const upload = async () => {
      await page.getByRole('button', { name: 'Import statement' }).first().click()
      await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: csv })
      return page.getByRole('dialog', { name: /^Review/ })
    }
    const review = await upload()
    await expect(review.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Change ABC MUTUAL FUND' }) })).toContainText('₹2,800')
    await expect(review.getByRole('region', { name: 'Already in the app' })).toHaveCount(0)
    await review.getByRole('button', { name: 'Save 3 payments' }).click()
    await expect(review).toBeHidden()

    // The same statement again: all three are already in the app.
    const again = await upload()
    await expect(again.getByRole('region', { name: 'Already in the app' })).toContainText('Already in the app (3)')
  })

test('an amount can be corrected before saving, on a card and on one payment of a group', async ({ page }) => {
  const dialog = await importStatement(page)
  const cards = dialog.getByTestId('review-cards')
  // One payment: its amount is on the card.
  const rajesh = cards.getByTestId('review-card').filter({ hasText: 'RAJESH KUMAR' })
  await rajesh.getByRole('button', { name: 'Change amount: RAJESH KUMAR' }).click()
  await rajesh.getByLabel('Amount: RAJESH KUMAR').fill('1250')
  await rajesh.getByLabel('Amount: RAJESH KUMAR').press('Enter')
  await expect(rajesh.getByRole('button', { name: 'Change amount: RAJESH KUMAR' })).toHaveText('₹1,250')
  await expect(rajesh).toContainText('was ₹1,200')

  // A group: each payment's amount, and the card's total follows.
  const amazon = cards.getByTestId('review-card').filter({ hasText: 'AMAZON' })
  await amazon.getByRole('button', { name: 'See the 2 payments' }).click()
  await amazon.getByRole('button', { name: /^Change amount: AMAZON.* on / }).last().click()
  await amazon.getByLabel(/^Amount: AMAZON.* on /).fill('1499')
  await amazon.getByLabel(/^Amount: AMAZON.* on /).blur()
  await expect(amazon).toContainText('₹3,898')
  await expect(amazon).toContainText('was ₹1,500')

  // Emptied: back to the statement's amount.
  await rajesh.getByRole('button', { name: 'Change amount: RAJESH KUMAR' }).click()
  await rajesh.getByLabel('Amount: RAJESH KUMAR').fill('')
  await rajesh.getByLabel('Amount: RAJESH KUMAR').press('Enter')
  await expect(rajesh.getByRole('button', { name: 'Change amount: RAJESH KUMAR' })).toHaveText('₹1,200')
  await expect(rajesh).not.toContainText('was ')
  await rajesh.getByRole('button', { name: 'Change amount: RAJESH KUMAR' }).click()
  await rajesh.getByLabel('Amount: RAJESH KUMAR').fill('1250')
  await rajesh.getByLabel('Amount: RAJESH KUMAR').press('Enter')

  await dialog.getByRole('button', { name: 'Save 10 payments' }).click()
  await expect(dialog).toBeHidden()
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill('RAJESH')
  await main.getByRole('button', { name: 'All', exact: true }).click()
  await expect(main.getByRole('listitem').filter({ hasText: 'RAJESH KUMAR' }).first()).toContainText('₹1,250')
})

test('a saved payment’s amount can be changed from its ⋯ menu', async ({ page }) => {
  const dialog = await importStatement(page)
  await dialog.getByRole('button', { name: 'Save 10 payments' }).click()
  await expect(dialog).toBeHidden()
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill('RAJESH')
  await main.getByRole('button', { name: 'All', exact: true }).click()
  const row = main.getByRole('listitem').filter({ hasText: 'RAJESH KUMAR' }).filter({ has: page.getByRole('combobox', { name: 'Category', exact: true }) }).first()
  await expect(row).toContainText('₹1,200')

  // Escape leaves it as it was.
  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Change amount' }).click()
  await row.getByLabel('Amount: RAJESH KUMAR').fill('999')
  await row.getByLabel('Amount: RAJESH KUMAR').press('Escape')
  await expect(row).toContainText('₹1,200')

  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Change amount' }).click()
  await row.getByLabel('Amount: RAJESH KUMAR').fill('1350')
  await row.getByLabel('Amount: RAJESH KUMAR').press('Enter')
  await expect(row.getByLabel('Amount: RAJESH KUMAR')).toHaveCount(0)
  await expect(row).toContainText('₹1,350')
  await page.reload()
  await main.getByPlaceholder('Merchant or reference').fill('RAJESH')
  await main.getByRole('button', { name: 'All', exact: true }).click()
  await expect(main.getByRole('listitem').filter({ hasText: 'RAJESH KUMAR' }).first()).toContainText('₹1,350')
})

test('the Needs review and Excluded counts are for the month chosen', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  // Something to review last month, and something left out this month.
  const day = (back: number) => {
    const d = new Date(Date.now() + 5.5 * 3600_000)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() - back)
    return `05/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
  }
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  const csv = ['Date,Description,Debit,Credit', `${day(1)},UPI/DR/775012349991/QWERTY TRADERS/HDFC/qwerty@okhdfc/Payment,640.00,`].join('\n')
  await page.locator('input[type=file]').setInputFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const review = page.getByRole('dialog', { name: /^Review/ })
  await review.getByRole('button', { name: /^Save 1 payment/ }).click()
  await expect(review).toBeHidden()

  const main = page.getByRole('main')
  const month = main.getByRole('combobox', { name: 'Month' })
  // Payment rows have a Select box (the merchant rules card has category boxes too).
  const rows = main.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Select', exact: true }) })
  const tab = (name: string) => main.getByRole('button', { name: new RegExp(`^${name} \\d+$`) })
  const countOf = async (name: string) => Number((await tab(name).innerText()).match(/(\d+)\s*$/)![1])
  for (const name of ['Needs review', 'Excluded']) {
    await tab(name).click()
    for (const index of [0, 1, 2, 3]) {
      await month.selectOption({ index })
      const n = await countOf(name)
      await expect(rows, `${name}, month option ${index}`).toHaveCount(n)
    }
  }
  // Last month holds the payment to review; all months hold at least as many as any one month.
  await tab('Needs review').click()
  await month.selectOption({ index: 2 })
  const lastMonth = await countOf('Needs review')
  expect(lastMonth).toBeGreaterThan(0)
  await month.selectOption({ index: 0 })
  expect(await countOf('Needs review')).toBeGreaterThanOrEqual(lastMonth)
})

test('the UPI payments Excel has no category source, status or person columns', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  await page.getByRole('main').getByRole('button', { name: 'Export' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Every UPI payment/ }).click()])
  // Stored uncompressed, so the sheet's XML reads as text.
  const text = readFileSync(await download.path()).toString('utf8')
  for (const kept of ['Date', 'Merchant', 'Amount', 'Category', 'UPI reference', 'Note']) expect(text).toContain(`>${kept}</t>`)
  for (const gone of ['Category source', 'Status', 'Person']) expect(text).not.toContain(`>${gone}</t>`)
})

test('confirming everything ticked leaves excluded and uncategorized payments as they are', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  const main = page.getByRole('main')
  const tab = (name: string) => main.getByRole('button', { name: new RegExp(`^${name} \\d+$`) })
  const countOf = async (name: string) => Number((await tab(name).innerText()).match(/(\d+)\s*$/)![1])
  await main.getByRole('button', { name: 'All', exact: true }).click()
  await main.getByRole('combobox', { name: 'Month' }).selectOption({ label: 'All months' })
  const excluded = await countOf('Excluded')
  expect(excluded).toBeGreaterThan(0)

  // Tick every payment, then Confirm.
  await main.getByRole('checkbox', { name: 'Select', exact: true }).first().check()
  await main.getByRole('button', { name: /^Select all \d+$/ }).click()
  await expect(main.getByText(/^Confirm leaves .*excluded/)).toBeVisible()
  await main.getByRole('button', { name: /^Confirm( \d+)?$/ }).click()

  // Excluded ones stay excluded; those without a category still wait for one.
  expect(await countOf('Excluded')).toBe(excluded)
  await tab('Needs review').click()
  const rows = main.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Select', exact: true }) })
  const n = await countOf('Needs review')
  await expect(rows).toHaveCount(n)
  for (const r of await rows.all()) await expect(r.getByRole('combobox', { name: 'Category', exact: true }).locator('option:checked')).toHaveText('Uncategorized')
})

test('a category set on ticked payments keeps excluded ones excluded', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'UPI Payments')
  const main = page.getByRole('main')
  const tab = (name: string) => main.getByRole('button', { name: new RegExp(`^${name} \\d+$`) })
  await main.getByRole('combobox', { name: 'Month' }).selectOption({ label: 'All months' })
  await tab('Excluded').click()
  const before = Number((await tab('Excluded').innerText()).match(/(\d+)\s*$/)![1])
  await main.getByRole('checkbox', { name: 'Select', exact: true }).first().check()
  await main.locator('.bg-slate-50').getByRole('combobox').first().selectOption({ label: 'Shopping' })
  await expect(tab('Excluded')).toHaveText(new RegExp(`${before}$`))
})
