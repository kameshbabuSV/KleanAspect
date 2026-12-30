import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('dismissing a reminder asks first, and can be cancelled', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Reminders')
  const row = page.getByTestId('due-row').filter({ hasText: 'Call landlord about lease renewal' })
  // Only Done is out on the row; the rest is in the ⋯ menu.
  await expect(row.getByRole('button', { name: 'Done' })).toBeVisible()
  await row.getByRole('button', { name: 'Item actions' }).click()
  await page.getByRole('menuitem', { name: 'Dismiss' }).click()
  const dialog = page.getByRole('dialog', { name: 'Dismiss this reminder?' })
  await expect(dialog).toContainText('You can restore it from the Dismissed tab')
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  await expect(row).toBeVisible()

  await row.getByRole('button', { name: 'Item actions' }).click()
  await page.getByRole('menuitem', { name: 'Dismiss' }).click()
  await page.getByRole('dialog', { name: 'Dismiss this reminder?' }).getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByRole('main').getByText('Call landlord about lease renewal')).toHaveCount(0)
  await page.getByRole('button', { name: /^Dismissed/ }).click()
  await expect(page.getByRole('main').getByText('Call landlord about lease renewal')).toBeVisible()
})

test('on a phone, reminder titles are shown in full and the amount sits under them', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await signIn(page)
  await openPage(page, 'Reminders')
  const title = page.getByRole('main').getByRole('link', { name: 'Domestic help salary' }).first()
  await expect(title).toBeVisible()
  // Not cut short: the link is as wide as its text needs.
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  const amount = page.getByRole('main').getByText('₹6,000', { exact: true }).first()
  const [t, a] = [await title.boundingBox(), await amount.boundingBox()]
  expect(a!.y).toBeGreaterThan(t!.y + t!.height - 1)
})

test('on a phone, the dashboard lists start short and expand', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await signIn(page)
  const attention = page.getByRole('main').locator('.rounded-xl').filter({ has: page.getByRole('heading', { name: 'Needs attention' }) })
  const more = attention.getByRole('button', { name: /^Show \d+ more$/ })
  await expect(more).toBeVisible()
  await more.click()
  await expect(attention.getByRole('button', { name: 'Show less' })).toBeVisible()
})
