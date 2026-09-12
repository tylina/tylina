import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

test('experimental compiler settings recompile without changing source, losing preview or restarting the Worker', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    const Base = Worker
    ;(window as any).compilerStarts = 0
    window.Worker = class extends Base {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (options?.name === 'Tylina compiler') (window as any).compilerStarts++
      }
    }
  })
  await page.goto('./')
  const source = '#let html_api = html\n#let accessibility_api = pdf.header-cell\n= Experimental settings'
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'features.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect.poll(() => savedMain(page)).toBe(source)
  const root = page.getByTestId('tylina-root')
  await expect(root).toHaveAttribute('data-compile-status', 'first-render-failed', { timeout: 60_000 })
  const starts = await page.evaluate(() => (window as any).compilerStarts)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('button', { name: 'Advanced', exact: true }).click()
  const html = settings.getByRole('switch', { name: 'HTML export (experimental)', exact: true })
  const accessibility = settings.getByRole('switch', { name: 'Accessibility extras (experimental)', exact: true })
  await expect(html).toHaveAttribute('aria-checked', 'false')
  await html.click()
  await accessibility.click()
  await expect(root).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect(page.locator('.typst-doc')).toBeVisible()
  await accessibility.click()
  await expect(root).toHaveAttribute('data-compile-status', 'failed')
  await expect(page.locator('.typst-doc')).toBeVisible()
  expect(await savedMain(page)).toBe(source)
  await accessibility.click()
  await expect(root).toHaveAttribute('data-compile-status', 'success')
  expect(await page.evaluate(() => (window as any).compilerStarts)).toBe(starts)
  await page.screenshot({ path: '../../.benchmarks/web-compiler-settings.png' })
  await page.reload()
  await expect(root).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  expect(await savedMain(page)).toBe(source)
  expect(errors).toEqual([])
})
