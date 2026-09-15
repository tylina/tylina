import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.ts', import.meta.url))}`

test('two real embeddings isolate edits, styles, bytes, host persistence, failures, and disposal', async ({ page }) => {
  const errors: string[] = []
  const workers = new Set<import('@playwright/test').Worker>()
  page.on('worker', (worker) => { workers.add(worker); worker.on('close', () => workers.delete(worker)) })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    indexedDB.open = () => { throw new DOMException('Storage denied', 'SecurityError') }
  })
  await page.goto(fixture)
  await page.evaluate(async (driver) => (await import(/* @vite-ignore */ driver)).mountEditors(), driver)
  const first = page.frameLocator('#first iframe')
  const second = page.frameLocator('#second iframe')
  await expect(first.locator('.typst-doc')).toBeVisible()
  await expect(second.locator('.typst-doc')).toBeVisible()
  await expect(first.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(second.locator('html')).toHaveAttribute('data-theme', 'dark')
  const cdp = await page.context().newCDPSession(page)
  const preview = first.getByTestId('document-preview')
  const beforeScale = await page.evaluate(() => [visualViewport?.scale, devicePixelRatio])
  const bounds = (await preview.boundingBox())!
  await cdp.send('Input.synthesizePinchGesture', {
    x: bounds.x + 250, y: bounds.y + 180, scaleFactor: 1.5, gestureSourceType: 'mouse'
  })
  await expect.poll(() => preview.getAttribute('data-preview-zoom')).not.toBe('1')
  await expect(second.getByTestId('document-preview')).toHaveAttribute('data-preview-zoom', '1')
  expect(await page.evaluate(() => [visualViewport?.scale, devicePixelRatio])).toEqual(beforeScale)
  await first.locator('[data-action="reset-preview-zoom"]').focus()
  await first.locator('[data-action="reset-preview-zoom"]').click()
  await expect(preview).toHaveAttribute('data-preview-zoom', '1')
  await cdp.detach()
  await expect(first.getByTestId('monaco-source-editor')).toHaveCount(0)
  const text = first.locator('.typst-text').first()
  await text.scrollIntoViewIfNeeded()
  const textBounds = (await text.boundingBox())!
  await page.mouse.click(textBounds.x + textBounds.width / 2, textBounds.y + textBounds.height / 2)
  await first.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('独立。')

  await expect.poll(() => page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(0), driver)).toContain('独立。')
  await expect.poll(() => page.evaluate(async (url) =>
    (await import(/* @vite-ignore */ url)).latestSelection(0), driver))
    .toEqual({ mainFile: '中文 #? %25.typ', activeFile: '中文 #? %25.typ' })
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(1), driver)).toBe('Second workspace.')
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).save(0), driver)).toBe(true)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).bytes(0), driver)).toEqual([...Buffer.from('Binary identity.')])

  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.rejectSaves(true)
    await api.split(0)
  }, driver)
  await first.getByTestId('monaco-source-editor').click({ position: { x: 90, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nUnsaved host work.')
  await expect(first.locator('#web-notice')).toContainText('Host storage is unavailable')
  await expect(first.locator('.workspaceSaveNotice').getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  await expect(first.locator('.workspaceSaveNotice').getByRole('button', { name: 'Save As…', exact: true })).toHaveCount(0)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).save(0), driver)).toBe(false)
  expect(await page.evaluate(async (url) => {
    try { await (await import(/* @vite-ignore */ url)).replace(0); return 'unexpected success' }
    catch (error) { return (error as Error).message }
  }, driver)).toContain('Save the current changes')
  await expect.poll(() => page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(0), driver)).toContain('Unsaved host work.')
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.rejectSaves(false)
    await api.save(0)
  }, driver)
  await expect(first.locator('#web-notice')).toBeHidden()
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    await api.replace(0)
  }, driver)
  await expect(first.locator('.typst-doc')).toBeVisible()
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(0), driver)).toBe('Next workspace.')
  await page.screenshot({ path: '../../.benchmarks/web-embedding.png' })
  const before = workers.size
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).dispose(0), driver)
  await expect(page.locator('#first iframe')).toHaveCount(0)
  await expect.poll(() => workers.size).toBeLessThan(before)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(1), driver)).toBe('Second workspace.')
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).dispose(1), driver)
  await expect.poll(() => workers.size).toBe(0)
  expect(errors).toEqual([])
})
