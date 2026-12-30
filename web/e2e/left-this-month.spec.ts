import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn, skipTour } from './helpers'

const tile = (page: Page) => page.locator('[data-tour="summary"] > div').filter({ hasText: 'Left this month' })
const leftText = (page: Page) => tile(page).locator('p.tabular').innerText()
const leftValue = async (page: Page) => {
  const t = await leftText(page)
  return (t.includes('−') ? -1 : 1) * Number(t.replace(/\D/g, ''))
}

test('left this month: real cash, unchanged by paying a bill, raised by income', async ({ page }) => {
  await signIn(page)
  await expect(tile(page)).toBeVisible()
  await page.screenshot({ path: 'test-results/left-this-month.png' })
  const before = await leftValue(page)
  const tileText = await tile(page).innerText()
  expect(tileText).toMatch(/still due by \d+ \w+/)

  // The card below spells out the same sum.
  await expect(page.getByText('Already paid (bills, subscriptions, savings, vehicles)')).toBeVisible()
  await expect(page.getByText(/^Still due by /)).toBeVisible()
  const amount = (await leftText(page)).replace('− ', '')
  await expect(page.locator('dl').getByText(/^(Left|Short) this month$/).locator('..')).toContainText(amount)

  // Paying a bill moves money from "still due" to "already paid": what's left stays the same.
  const due = page.getByText(/^Still due by /).locator('..')
  const dueBefore = await due.innerText()
  await openPage(page, 'Bills & Payments')
  // The electricity bill is overdue in the demo, so it's in "still due".
  await page.getByRole('link', { name: 'Electricity' }).first().click()
  await page.getByRole('button', { name: /^(Mark as paid|Pay|Pay rest|Mark rest paid)$/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(dialog).toHaveCount(0)
  await openPage(page, 'Dashboard')
  await expect(due).not.toHaveText(dueBefore)
  expect(await leftValue(page)).toBe(before)

  // Money coming in raises it.
  await openPage(page, 'Income')
  await page.getByRole('button', { name: 'Add income' }).first().click()
  const add = page.getByRole('dialog', { name: 'Add income' })
  await add.getByLabel('From').fill('Diwali bonus')
  await add.getByLabel('Amount').fill('25000')
  await add.getByRole('button', { name: 'Add income' }).click()
  await openPage(page, 'Dashboard')
  await expect.poll(() => leftValue(page)).toBe(before + 25000)
})

test('starting partway through a month: says only spends since then count, and offers to add earlier ones', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00'))
  await page.goto('/login')
  await page.getByLabel('Username').fill('new')
  await page.locator('input[autocomplete="current-password"]').fill('new')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('Your name').fill('Arun')
  await page.getByLabel('PIN', { exact: true }).fill('2468')
  await page.getByLabel('Confirm PIN').fill('2468')
  await page.getByRole('button', { name: 'Create profile' }).click()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await skipTour(page)
  await page.getByLabel('Your monthly take-home salary').fill('100000')
  await page.getByRole('button', { name: 'Save salary' }).click()

  const note = page.getByRole('region', { name: 'Your first month' })
  await expect(note).toContainText('Your first month started on 30 Dec')
  await expect(note).toContainText('December’s salary counts in full')
  await expect(tile(page)).toContainText('Spends since 30 Dec, when you started')
  await page.screenshot({ path: `test-results/first-month-${test.info().project.name}.png` })

  // An earlier spend brings the number down.
  await note.getByRole('button', { name: 'Add earlier spend' }).click()
  const add = page.getByRole('dialog', { name: 'Add spend' })
  await add.getByLabel('Amount').fill('18000')
  await add.getByRole('radio', { name: /Housing|Rent/ }).first().click()
  await add.getByRole('button', { name: 'Add spend' }).click()
  await expect(add).toHaveCount(0)
  await expect.poll(() => leftValue(page)).toBe(82000)

  // The budget page says the same; "Got it" hides it on both.
  await openPage(page, 'Monthly budget')
  const budgetNote = page.getByRole('region', { name: 'Your first month' })
  await expect(budgetNote).toBeVisible()
  await budgetNote.getByRole('button', { name: 'Got it' }).click()
  await expect(budgetNote).toHaveCount(0)
  await openPage(page, 'Dashboard')
  await expect(page.getByRole('region', { name: 'Your first month' })).toHaveCount(0)
})

test('a household that started in an earlier month sees no first-month note', async ({ page }) => {
  await signIn(page)
  await expect(tile(page)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Your first month' })).toHaveCount(0)
})
