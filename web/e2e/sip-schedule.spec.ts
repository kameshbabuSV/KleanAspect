import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('a weekly SIP is debited on the weekday chosen', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'Add SIP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a SIP' })
  await dialog.getByLabel('Fund / scheme').fill('Weekly Wednesday Fund')
  await dialog.getByLabel('How often').selectOption('weekly')
  await dialog.getByLabel('SIP amount (each instalment)').fill('800')
  await dialog.getByLabel('Debit day').selectOption({ label: 'Wednesday' })
  await expect(dialog.getByText('Debited every Wednesday.')).toBeVisible()
  // The first instalment moved to the next Wednesday.
  const first = new Date(`${await dialog.getByLabel('First instalment').inputValue()}T00:00:00`)
  expect(first.getDay()).toBe(3)
  await dialog.getByRole('switch', { name: /Auto-debit/ }).click()
  await dialog.getByRole('button', { name: 'Add SIP' }).click()
  await expect(page.getByRole('button', { name: /Weekly Wednesday Fund/ }).first()).toContainText('₹800 every Wednesday')
})

test('a SIP steps up every year, its amount can be changed from a date, and it reminds on the days chosen', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'Add SIP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a SIP' })
  await dialog.getByLabel('Fund / scheme').fill('Step Up Bluechip')
  await dialog.getByLabel('SIP amount (monthly)').fill('5000')
  // Started 14 months ago: one anniversary has passed.
  const start = new Date()
  start.setDate(1)
  start.setMonth(start.getMonth() - 14)
  await dialog.getByRole('textbox', { name: /^Started on/ }).fill(iso(start))
  await dialog.getByLabel('Step up every year').selectOption('percent')
  await dialog.getByLabel('Each year, %').fill('10')
  await expect(dialog.getByText('Now ₹5,500, steps up 10% every year.')).toBeVisible()
  // Remind the day before and 3 days before instead of 2 days before.
  await dialog.getByRole('button', { name: '2 days before' }).click()
  await dialog.getByRole('button', { name: '1 day before' }).click()
  await dialog.getByRole('button', { name: '3 days before' }).click()
  await dialog.getByRole('switch', { name: /Auto-debit/ }).click()
  await dialog.getByRole('button', { name: 'Add SIP' }).click()

  const card = page.getByRole('button', { name: /Step Up Bluechip/ }).first()
  await expect(card).toContainText('₹5,500 on day 5')
  await card.click()
  await expect(page.getByText(/steps up 10% every year/).first()).toBeVisible()

  // Raised by 20% from today at the fund house.
  await page.getByRole('button', { name: 'More actions for Step Up Bluechip' }).click()
  await page.getByRole('menuitem', { name: 'Change amount' }).click()
  const change = page.getByRole('dialog', { name: "Change Step Up Bluechip's amount" })
  await change.getByLabel('Change by').selectOption('percent')
  await change.getByLabel('Percent more').fill('20')
  await expect(change.getByText('₹6,600 (+20%)')).toBeVisible()
  await change.getByRole('button', { name: 'Save new amount' }).click()
  await expect(card).toContainText('₹6,600 on day 5')

  // The edit form lists the change and keeps the reminder days.
  await page.getByRole('button', { name: 'More actions for Step Up Bluechip' }).click()
  await page.getByRole('menuitem', { name: 'Edit SIP' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Step Up Bluechip' })
  await expect(edit.getByRole('list', { name: 'Amount changes' })).toContainText('₹6,600 (+20%)')
  await expect(edit.getByRole('button', { name: '1 day before' })).toHaveAttribute('aria-pressed', 'true')
  await expect(edit.getByRole('button', { name: '3 days before' })).toHaveAttribute('aria-pressed', 'true')
  await expect(edit.getByRole('button', { name: '2 days before' })).toHaveAttribute('aria-pressed', 'false')
})

test('a SIP started years ago can record every past instalment from the first one', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'Add SIP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a SIP' })
  await dialog.getByLabel('Fund / scheme').fill('Old Weekly Fund')
  await dialog.getByLabel('How often').selectOption('weekly')
  await dialog.getByLabel('SIP amount (each instalment)').fill('500')
  // Exactly 104 weeks ago: 104 instalments fell due before today (not just the last 12 months).
  const start = new Date()
  start.setDate(start.getDate() - 7 * 104)
  await dialog.getByLabel('First instalment').fill(iso(start))
  const past = dialog.getByLabel(/Already paid the 104 instalments before today/)
  await expect(past).toBeVisible()
  await expect(dialog.getByText(/go back at most/)).toHaveCount(0)
  await past.check()
  await dialog.getByRole('switch', { name: /Auto-debit/ }).click()
  await dialog.getByRole('button', { name: 'Add SIP' }).click()
  await expect(page.getByRole('button', { name: /Old Weekly Fund/ }).first()).toContainText('104 instalments')
})
