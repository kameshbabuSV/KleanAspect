import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('Coming up shows each amount once: a day total only when a day has more than one', async ({ page }) => {
  await signIn(page)
  const card = page.getByRole('heading', { name: 'Coming up' }).locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  const days = card.locator('div.sticky')
  await expect(days.first()).toBeVisible()
  let single = 0
  for (const day of await days.all()) {
    const rows = day.locator('xpath=..').getByTestId('due-row')
    const n = await rows.count()
    const header = await day.innerText()
    if (n === 1) {
      single++
      expect(header).not.toContain('₹')
    } else if (header.includes('₹')) expect(header).toContain('in all')
  }
  expect(single).toBeGreaterThan(0)
})

test('big bills are starred in Coming up, with one summary line instead of a second list', async ({ page }) => {
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Important upcoming bills' })).toHaveCount(0)
  const summary = page.getByTestId('big-bills')
  await expect(summary).toContainText(/\d+ big bills? in the next 30 days · ₹/)
  const n = Number((await summary.innerText()).match(/(\d+) big bill/)![1])
  expect(n).toBeGreaterThan(0)
  // The big bills are in the one list, starred.
  await expect(page.getByTestId('due-row').filter({ has: page.getByLabel('Big bill') }).first()).toBeVisible()
})
