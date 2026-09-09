import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'
import { exercisePreambleTyping } from './fixtures/preamble-typing'

for (const body of ['', 'Body.']) test(`Preamble caret follows typing, IME and history with ${body ? 'a suffix' : 'an empty document'}`, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await page.getByTestId('document-input-bridge').focus()
  if (body) await page.keyboard.insertText(body)
  await expect.poll(() => savedMain(page)).toBe(body)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await webMenuAction(page, 'Display', 'Toggle Preamble Area')
  const preamble = page.getByTestId('document-preamble-area')
  await expect(preamble.getByRole('textbox', { name: 'Editor content', exact: true })).toBeFocused()
  await exercisePreambleTyping(page, preamble)
  await expect.poll(() => savedMain(page)).toBe(body)
  // Escape discards the entire local draft, including its local history.
  await page.keyboard.press('Escape')
  await expect(preamble).toHaveCount(0)
  await expect.poll(() => savedMain(page)).toBe(body)
})
