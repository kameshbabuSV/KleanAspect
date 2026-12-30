import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('cash and card spends show as typed on the Spending page, and can be filtered from UPI ones', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Monthly budget')
  await page.getByRole('button', { name: 'Add spend' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add spend' })
  await dialog.getByPlaceholder('0').fill('437')
  await dialog.getByRole('radio', { name: /Groceries/ }).click()
  await dialog.getByLabel('Note').fill('Weekly vegetables (cash)')
  await dialog.getByRole('button', { name: 'Add spend' }).click()
  await expect(dialog).toHaveCount(0)

  await openPage(page, 'Spending')
  await expect(page.getByRole('heading', { name: 'Spending', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: /^All/ }).first().click()
  const spend = page.getByRole('listitem').filter({ hasText: 'Weekly vegetables (cash)' })
  await expect(spend).toContainText('Cash / card, added by hand')
  // Not turned into a statement-style merchant key.
  await expect(page.getByText('WEEKLY VEGETABLES CASH')).toHaveCount(0)
  // The note isn't repeated under its own name.
  await expect(spend.getByText('Weekly vegetables (cash)')).toHaveCount(1)

  const source = page.getByRole('combobox', { name: 'Source' })
  await source.selectOption('upi')
  await expect(spend).toHaveCount(0)
  await source.selectOption('manual')
  await expect(spend).toHaveCount(1)
  await expect(page.getByRole('listitem').filter({ hasText: ' · UPI' })).toHaveCount(0)
})
