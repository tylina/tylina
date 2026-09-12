import { expect, type Page } from '@playwright/test'
import { savedMain } from '../helpers'

export async function verifySelectionHandoff(page: Page): Promise<void> {
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('A document for selection.')
  await expect.poll(() => savedMain(page)).toBe('A document for selection.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Fast')
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('er')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.insertText('!')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  const lens = page.getByTestId('source-lens-monaco-editor')
  await expect(lens).toBeVisible()
  await expect(lens).toContainText('Fase!r')
  await expect.poll(() => savedMain(page)).toBe('A document for selection.')
  await page.getByTestId('source-lens-commit').click()
  await expect.poll(() => savedMain(page)).toBe('A document for selectionFase!r')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => savedMain(page)).toBe('A document for selection.')
}
