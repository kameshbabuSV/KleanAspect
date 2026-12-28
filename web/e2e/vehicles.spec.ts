import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test.beforeEach(async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Vehicle Companion')
})

test('add fuel with just the amount: counts as spending, no litres or reading needed', async ({ page }) => {
  const spent = page.getByText(/^Spent in \d{4}$/).locator('../..')
  await expect(spent).toBeVisible()
  const before = await spent.innerText()

  await page.getByRole('button', { name: 'Add fuel' }).click()
  const dialog = page.getByRole('dialog')
  // Mileage details are folded away; the demo's own entries have them, so open here means "tracks mileage".
  await dialog.getByLabel(/^Amount paid/).fill('777')
  await dialog.getByRole('button', { name: 'Add entry' }).click()
  await expect(dialog).toHaveCount(0)

  // The new row shows dashes where litres, price and reading would be.
  const row = page.getByRole('row').filter({ hasText: '777' })
  await expect(row).toHaveCount(1)
  await expect(row.getByText('—')).toHaveCount(3)
  await expect(row.getByText('partial')).toHaveCount(0)
  await expect(spent).not.toHaveText(before)
})

test('fuel form: a wrong optional value is caught, an empty one is fine', async ({ page }) => {
  await page.getByRole('button', { name: 'Add fuel' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Add entry' }).click()
  await expect(dialog.getByText('Enter the amount paid.')).toBeVisible()

  await dialog.getByLabel(/^Amount paid/).fill('500')
  const more = dialog.getByRole('button', { name: 'More details (for mileage)' })
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click()
  await dialog.getByLabel(/^Odometer/).fill('0')
  await dialog.getByRole('button', { name: 'Add entry' }).click()
  await expect(dialog.getByText(/Leave the odometer empty/)).toBeVisible()
  await dialog.getByLabel(/^Odometer/).fill('')
  await dialog.getByRole('button', { name: 'Add entry' }).click()
  await expect(dialog).toHaveCount(0)
})

test('add a service without an odometer: next service is set by date', async ({ page }) => {
  await page.getByRole('button', { name: 'Add service' }).click()
  const dialog = page.getByRole('dialog')
  // A periodic service suggests 6 months, so a reminder always exists.
  await expect(dialog.getByText(/You’ll be reminded before/)).toBeVisible()
  await dialog.getByRole('button', { name: 'In 1 year' }).click()
  await dialog.getByLabel(/^Cost/).fill('4321')
  await dialog.getByRole('button', { name: 'Add record' }).click()
  await expect(dialog).toHaveCount(0)

  const item = page.getByRole('listitem').filter({ hasText: '4,321' })
  await expect(item).toBeVisible()
  await expect(item).not.toContainText('km')
  // The next service tile picks up the new date, a year out.
  const next = page.getByText('Next service', { exact: true }).locator('../..')
  await expect(next).toContainText('in 12 months')
})

test('service picked as "not needed" for a repair sets no reminder', async ({ page }) => {
  await page.getByRole('button', { name: 'Add service' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Type/).selectOption({ label: 'Repair' })
  await expect(dialog.getByText(/You’ll be reminded before/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Pick a date' }).click()
  await dialog.getByLabel(/^Cost/).fill('900')
  await dialog.getByRole('button', { name: 'Add record' }).click()
  await expect(dialog.getByText(/Pick the next service date/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Not needed' }).click()
  await dialog.getByRole('button', { name: 'Add record' }).click()
  await expect(dialog).toHaveCount(0)
})
