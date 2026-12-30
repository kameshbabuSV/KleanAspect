import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openPage, skipTour } from './helpers'

async function addPerson(page: Page, name: string, relationship: string, birthDate?: string) {
  const card = page.getByRole('main')
  await card.getByRole('button', { name: 'Add person' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add someone you look after' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByLabel('Relationship (optional)').fill(relationship)
  if (birthDate) await dialog.getByLabel('Birth date (optional)').fill(birthDate)
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('people you look after: a bill and a spend say who they were for, and Household totals them', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00'))
  await page.goto('/login')
  await page.getByLabel('Username').fill('new')
  await page.locator('input[autocomplete="current-password"]').fill('new')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('Your name').fill('Arun')
  await page.getByLabel('PIN', { exact: true }).fill('2468')
  await page.getByLabel('Confirm PIN').fill('2468')
  await page.getByRole('button', { name: 'Create profile' }).click()
  const starter = page.getByRole('region', { name: 'Add your monthly bills' })
  await starter.getByRole('button', { name: 'Add Rent' }).click()
  await starter.getByLabel('Rent amount').fill('6000')
  await starter.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await skipTour(page)

  // A login with one profile still has the list.
  await openPage(page, 'Household')
  await expect(page.getByText('Add your child, your parents or a brother at college.')).toBeVisible()
  await addPerson(page, 'Ravi', 'Brother')
  await addPerson(page, 'Baby', 'Son', '2025-12-01')
  const people = page.getByRole('list', { name: 'People you look after' })
  await expect(people.getByRole('listitem')).toHaveCount(2)
  await expect(people.getByRole('listitem').filter({ hasText: 'Baby' })).toContainText('Son · 12 months old')

  // The rent is Ravi's hostel: the bill says so, and paying it counts for him.
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Rent' }).first().click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Rent' })
  await edit.getByLabel('Spent on').selectOption({ label: 'Ravi (Brother)' })
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByText('For Ravi')).toBeVisible()
  await page.getByRole('button', { name: /^(Mark as paid|Pay)$/ }).first().click()
  const pay = page.getByRole('dialog')
  await pay.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(pay).toHaveCount(0)

  // A doctor's visit for the baby, added by hand.
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Add spend' }).first().click()
  const spend = page.getByRole('dialog', { name: 'Add spend' })
  await spend.getByPlaceholder('0').fill('800')
  await spend.getByRole('radio', { name: /Health/ }).click()
  await spend.getByLabel('Note').fill('Pediatrician visit')
  await spend.getByLabel('Spent on').selectOption({ label: 'Baby (Son)' })
  await spend.getByRole('button', { name: 'Add spend' }).click()
  await expect(spend).toHaveCount(0)

  await openPage(page, 'Household')
  await expect(people.getByRole('listitem').filter({ hasText: 'Ravi' })).toContainText('₹6,000')
  await expect(people.getByRole('listitem').filter({ hasText: 'Baby' })).toContainText('₹800')

  // Spending: the row says who it was for, and the filter finds it.
  await openPage(page, 'Spending')
  await page.getByRole('button', { name: /^All/ }).first().click()
  const row = page.getByRole('listitem').filter({ hasText: 'Pediatrician visit' })
  await expect(row.getByRole('combobox', { name: 'Spent on' })).toHaveValue(/.+/)
  const filter = page.getByRole('combobox', { name: 'Spent on' }).first()
  await filter.selectOption({ label: 'The household only' })
  await expect(row).toHaveCount(0)
  await filter.selectOption({ label: 'Baby (Son)' })
  await expect(row).toHaveCount(1)

  // Removing someone keeps what was spent; it becomes the household's own.
  await openPage(page, 'Household')
  await page.getByRole('button', { name: 'More actions for Baby' }).click()
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await page.getByRole('dialog', { name: 'Remove Baby?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(people.getByRole('listitem')).toHaveCount(1)
  await openPage(page, 'Spending')
  await page.getByRole('button', { name: /^All/ }).first().click()
  await expect(row).toHaveCount(1)
  await expect(row.getByRole('combobox', { name: 'Spent on' })).toHaveValue('')
})

test('a member can add someone the household looks after', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username').fill('admin')
  await page.locator('input[autocomplete="current-password"]').fill('admin')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Lekhaa/ }).click()
  await page.getByLabel('PIN', { exact: true }).fill('2580')
  await page.getByLabel('Confirm PIN').fill('2580')
  await page.getByRole('button', { name: 'Save PIN and continue' }).click()
  await skipTour(page)
  await openPage(page, 'Household')
  await addPerson(page, 'Amma & Appa', 'Parents')
  await expect(page.getByRole('list', { name: 'People you look after' })).toContainText('Amma & Appa')
})

test('statement review, bulk changes, subscriptions and the Monthly budget all know who a spend was for', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username').fill('admin')
  await page.locator('input[autocomplete="current-password"]').fill('admin')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Kamesh/ }).click()
  await page.getByLabel('PIN', { exact: true }).fill('1234')
  await page.getByLabel('Confirm PIN').fill('1234')
  await page.getByRole('button', { name: 'Save PIN and continue' }).click()
  await skipTour(page)
  await openPage(page, 'Household')
  await addPerson(page, 'Amma & Appa', 'Parents')

  // Reviewing a statement: Rajesh is the money sent home.
  await openPage(page, 'Spending')
  await page.getByRole('button', { name: 'Import statement' }).first().click()
  await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('./fixtures/upi-statement.csv', import.meta.url)))
  const review = page.getByRole('dialog', { name: /^Review/ })
  const cards = review.getByTestId('review-cards')
  const rajesh = cards.getByTestId('review-card').filter({ hasText: 'RAJESH KUMAR' })
  await rajesh.getByRole('button', { name: /Family support/ }).click()
  await rajesh.getByLabel('Spent on: RAJESH KUMAR').selectOption({ label: 'Amma & Appa (Parents)' })
  await cards.getByTestId('review-card').filter({ hasText: 'AMAZON' }).getByRole('button', { name: /Shopping/ }).click()
  await review.getByRole('button', { name: /^Save \d+ payments$/ }).click()
  await expect(review).toBeHidden()

  await page.getByRole('button', { name: /^All/ }).first().click()
  const filter = page.getByRole('combobox', { name: 'Spent on' }).first()
  await filter.selectOption({ label: 'Amma & Appa (Parents)' })
  await expect(page.getByRole('listitem').filter({ hasText: 'RAJESH KUMAR' }).first()).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'AMAZON' })).toHaveCount(0)

  // Several at once: the Amazon orders were medicines for them.
  await filter.selectOption({ label: 'Spent on anyone' })
  const amazon = await page.getByRole('listitem').filter({ hasText: 'AMAZON' }).all()
  for (const row of amazon) await row.getByRole('checkbox', { name: 'Select' }).check()
  await page.getByRole('combobox', { name: 'Set spent on for the selected payments' }).selectOption({ label: 'Amma & Appa (Parents)' })
  await filter.selectOption({ label: 'Amma & Appa (Parents)' })
  await expect(page.getByRole('listitem').filter({ hasText: 'AMAZON' })).toHaveCount(amazon.length)

  // Subscriptions can say so too.
  await openPage(page, 'Subscription Tracker')
  await page.getByRole('button', { name: /Add subscription/ }).first().click()
  await expect(page.getByRole('dialog').getByLabel('Spent on')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  await openPage(page, 'Monthly budget')
  const card = page.getByRole('list', { name: 'Spent on each person' })
  await expect(card).toContainText('Amma & Appa (Parents)')
})
