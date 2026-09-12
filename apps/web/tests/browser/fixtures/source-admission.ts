import { expect, type Page } from '@playwright/test'
import { savedMain, downloadMain, webMenuAction } from '../helpers'

export async function verifyImportedSource(page: Page): Promise<void> {
  const mixed = '\ufeff= Imported source\r\n\n中文.\rTail.\n'
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'mixed.typ', mimeType: 'text/plain', buffer: Buffer.from(mixed) })
  await expect.poll(() => savedMain(page)).toBe(mixed)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await expect(page.getByTestId('monaco-source-editor')).toBeVisible()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('Typed')
  await expect.poll(() => savedMain(page)).toBe(mixed + 'Typed')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => savedMain(page)).toBe(mixed)
  await page.reload()
  await expect(page.getByTestId('monaco-source-editor')).toBeVisible()
  await expect.poll(() => savedMain(page)).toBe(mixed)
  expect(await downloadMain(page)).toBe(mixed)
}
