import { expect, test } from '@playwright/test'
import { savedMain } from './helpers'

test('initial session read failure preserves the old workspace and retries without replacing the page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const input = page.getByTestId('document-input-bridge')
  await input.waitFor(); await input.focus()
  await page.keyboard.insertText('My existing draft must survive startup failure.')
  await expect.poll(() => savedMain(page)).toBe('My existing draft must survive startup failure.')
  const address = page.url()
  await page.addInitScript(() => {
    const original = IDBDatabase.prototype.transaction
    Object.assign(window, { restoreStartupStorage: () => { IDBDatabase.prototype.transaction = original } })
    IDBDatabase.prototype.transaction = function (...args: Parameters<typeof original>) {
      if (this.name === 'tylina-workspaces') throw new DOMException('Cannot read stored workspaces', 'UnknownError')
      return original.apply(this, args)
    }
  })
  await page.reload()
  const recovery = page.getByRole('region', { name: 'Open Tylina' })
  await expect(recovery).toBeVisible()
  await expect(page.getByTestId('tylina-root')).toHaveCount(0)
  await page.screenshot({ path: '../../.benchmarks/web-startup-recovery.png' })
  await page.evaluate(() => Reflect.get(window, 'restoreStartupStorage')())
  expect(await savedMain(page)).toBe('My existing draft must survive startup failure.')
  await recovery.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(input).toBeVisible()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  expect(page.url()).toBe(address)
  expect(await savedMain(page)).toBe('My existing draft must survive startup failure.')
})

test('denied site storage offers a focused localized retry in a narrow dark window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'zh-CN')
    localStorage.setItem('tylina.colorTheme', 'dark')
    const original = IDBFactory.prototype.open
    Object.assign(window, { allowSiteStorage: () => { IDBFactory.prototype.open = original } })
    IDBFactory.prototype.open = function () { throw new DOMException('Site storage denied', 'SecurityError') }
  })
  await page.goto('./')
  const recovery = page.getByRole('region', { name: '打开 Tylina', exact: true })
  await expect(recovery).toContainText('请允许 Tylina 保存网站数据')
  const retry = recovery.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeFocused()
  await expect(retry).toBeInViewport()
  expect(await recovery.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await page.screenshot({ path: '../../.benchmarks/web-startup-recovery-dark.png' })
  await page.evaluate(() => Reflect.get(window, 'allowSiteStorage')())
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect(recovery).toHaveCount(0)
})

test('an older tab blocking a database upgrade can be closed and the editor retried in place', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const owner = await context.newPage()
  const ownerUrl = new URL('old-editor', test.info().project.use.baseURL!).href
  await owner.route(ownerUrl, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Old editor fixture</title>' }))
  await owner.goto(ownerUrl)
  await owner.evaluate(() => new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open('tylina-workspaces', 3)
    opening.onsuccess = () => { Reflect.set(window, 'oldWorkspaceDatabase', opening.result); resolve() }
    opening.onerror = () => reject(opening.error)
  }))
  await page.goto('./')
  const recovery = page.getByRole('region', { name: 'Open Tylina', exact: true })
  await expect(recovery).toContainText('Close other Tylina tabs')
  await expect(page.getByTestId('tylina-root')).toHaveCount(0)
  await owner.close()
  await recovery.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  const input = page.getByTestId('document-input-bridge')
  await input.focus(); await page.keyboard.insertText('Recovered after closing the old tab.')
  await expect.poll(() => savedMain(page)).toBe('Recovered after closing the old tab.')
})
