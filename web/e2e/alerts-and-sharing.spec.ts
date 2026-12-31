import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('the monthly report downloads as a picture and as a one-page PDF', async ({ page }) => {
  // No share sheet in the test browser: the picture is downloaded instead.
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Previous month' }).click()

  const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Share as picture' }).click()])
  expect(png.suggestedFilename()).toMatch(/^KleanAspect - Monthly report - Household - \w+ \d{4}\.png$/)

  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF', exact: true }).click()])
  expect(pdf.suggestedFilename()).toMatch(/^KleanAspect - Monthly report - Household - \w+ \d{4}\.pdf$/)
  const fs = await import('node:fs/promises')
  const bytes = await fs.readFile((await pdf.path())!)
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(bytes.subarray(-6).toString()).toContain('%%EOF')
  if (process.env.EXPORT_DIR) {
    await png.saveAs(`${process.env.EXPORT_DIR}/${png.suggestedFilename()}`)
    await pdf.saveAs(`${process.env.EXPORT_DIR}/${pdf.suggestedFilename()}`)
  }
})

test('a service paid by UPI every month is suggested as a subscription and can be added', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Subscription Tracker')
  const found = page.getByText(/Found in your UPI payments/)
  await expect(found).toBeVisible()
  const row = page.getByRole('listitem').filter({ hasText: 'JioHotstar' }).filter({ hasText: '3 payments' })
  await expect(row).toContainText('₹299 a month')

  await row.getByRole('button', { name: 'Add' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Name')).toHaveValue('JioHotstar')
  await dialog.getByRole('button', { name: /^(Add|Save)/ }).last().click()
  await expect(dialog).toHaveCount(0)
  await expect(found).toHaveCount(0)
})

test('a suggested subscription can be waved off and stays gone', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Subscription Tracker')
  const row = page.getByRole('listitem').filter({ hasText: 'JioHotstar' }).filter({ hasText: '3 payments' })
  await row.getByRole('button', { name: 'Not a subscription' }).click()
  await expect(page.getByText(/Found in your UPI payments/)).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('life-maintenance:sub-suggestions-dismissed'))).toMatch(/jiohotstar/i)
  await openPage(page, 'Dashboard')
  await openPage(page, 'Subscription Tracker')
  await expect(page.getByRole('heading', { name: /Subscription/ }).first()).toBeVisible()
  await expect(page.getByText(/Found in your UPI payments/)).toHaveCount(0)
})

test('the budget alert percentage is set in Settings and shown with the plan', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Settings')
  await page.getByLabel('Budget alerts').selectOption('90')
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Plan & income' }).click()
  await expect(page.getByText('Devices get a morning alert once a category reaches 90% of its plan.')).toBeVisible()
})

test('the calendar page offers a self-updating calendar link once signed in to a real account', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Calendar')
  await expect(page.getByText('A calendar that updates itself')).toBeVisible()
  await expect(page.getByText(/Sign in with your account to get a link/)).toBeVisible()
})
