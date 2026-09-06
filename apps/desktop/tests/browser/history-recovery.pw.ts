import { expect, test } from '@playwright/test'
import { savedMain } from './helpers'

test('history can retry denied connections and aborted writes without losing source or old versions', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    const original = IDBFactory.prototype.open
    Object.assign(window, { allowHistoryStorage: () => { IDBFactory.prototype.open = original } })
    IDBFactory.prototype.open = function (...args: Parameters<typeof original>) {
      if (args[0] === 'tylina-workspaces-history') throw new DOMException('History storage denied', 'SecurityError')
      return original.apply(this, args)
    }
  })
  await page.goto('./')
  const input = page.getByTestId('document-input-bridge')
  await input.waitFor(); await input.focus()
  await page.keyboard.insertText('A durable document, even without history.')
  await expect.poll(() => savedMain(page)).toBe('A durable document, even without history.')
  await page.getByRole('button', { name: 'Version History', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Version History', exact: true })
  await expect(dialog).toContainText('Browser storage is unavailable')
  await expect(dialog).not.toContainText('No versions recorded yet.')
  await page.evaluate(() => Reflect.get(window, 'allowHistoryStorage')())
  await dialog.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(1)
  await expect(dialog.locator('.isError')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction
    Object.assign(window, { allowHistoryWrites: () => { IDBDatabase.prototype.transaction = original } })
    IDBDatabase.prototype.transaction = function (...args: Parameters<typeof original>) {
      const result = original.apply(this, args)
      if (this.name === 'tylina-workspaces-history' && args[1] === 'readwrite') queueMicrotask(() => result.abort())
      return result
    }
  })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\nA second version while history is unavailable.')
  const current = 'A durable document, even without history.\nA second version while history is unavailable.'
  await expect.poll(() => savedMain(page)).toBe(current)
  await page.getByRole('button', { name: 'Version History', exact: true }).click()
  await expect(dialog.locator('.isError')).toHaveText('Version history could not be saved. Use Refresh to try again.')
  await page.screenshot({ path: '../../.benchmarks/web-history-recovery.png' })
  await page.evaluate(() => Reflect.get(window, 'allowHistoryWrites')())
  await dialog.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(2)
  await dialog.locator('.workspaceHistoryVersions > button').last().click()
  await expect(dialog.getByRole('button', { name: 'Restore this version' })).toBeVisible()
  expect(await savedMain(page)).toBe(current)
  await page.keyboard.press('Escape')
  await page.reload()
  await page.evaluate(() => Reflect.get(window, 'allowHistoryStorage')())
  await page.getByRole('button', { name: 'Version History', exact: true }).click()
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(2)
  expect(await savedMain(page)).toBe(current)
})
