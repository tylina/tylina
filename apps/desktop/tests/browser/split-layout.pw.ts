import { expect, test } from '@playwright/test'
import { savedMain } from './helpers'

test('resizing Split across the narrow layout keeps both editing surfaces visible and preserves the live source model', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const input = page.getByTestId('document-input-bridge')
  await input.waitFor(); await input.focus(); await page.keyboard.insertText('A visible document.')
  await expect.poll(() => savedMain(page)).toBe('A visible document.')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  const source = page.getByTestId('monaco-source-editor')
  const modelView = await source.locator('.monaco-editor').elementHandle()
  let expected = 'A visible document.'
  for (const width of [720, 390, 900, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.locator('.typst-doc')).toBeInViewport()
    const a = await source.boundingBox(), b = await page.locator('.documentSurface').boundingBox()
    expect(a!.height).toBeGreaterThan(100)
    expect(b!.height).toBeGreaterThan(100)
    if (width <= 760) expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y + 1)
    else expect(a!.x + a!.width).toBeLessThanOrEqual(b!.x)
    expect(await modelView!.evaluate((node) => node.isConnected)).toBe(true)
    await source.click({ position: { x: 100, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    const addition = ` Width ${width}.`
    await page.keyboard.insertText(addition); expected += addition
    await expect.poll(() => savedMain(page)).toBe(expected)
    if (width === 390) await page.screenshot({ path: '../../.benchmarks/web-split-narrow.png' })
  }
})
