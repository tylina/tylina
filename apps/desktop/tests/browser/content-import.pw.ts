import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
})

test('imports semantic HTML through real compilation into the captured Source selection with exact Undo and focus', async ({ page }) => {
  const input = page.getByTestId('document-input-bridge')
  await input.focus(); await page.keyboard.insertText('Alpha Beta')
  await expect.poll(() => savedMain(page)).toBe('Alpha Beta')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 170, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(raw).toBeFocused()
  const toolbar = (await dialog.locator('.contentImportSourceToolbar').boundingBox())!
  const pane = (await dialog.locator('.contentImportSourcePane').boundingBox())!
  const inputBounds = (await raw.boundingBox())!
  expect(inputBounds.y).toBeCloseTo(toolbar.y + toolbar.height, 0)
  expect(inputBounds.height).toBeGreaterThan(pane.height * 0.8)
  await raw.fill('<strong>Imported 世界</strong>')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('html')
  await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await dialog.getByRole('tab', { name: 'Source', exact: true }).click()
  const converted = (await dialog.locator('.contentImportConvertedSource').textContent())!
  expect(converted).toContain('Imported 世界')
  expect(converted).not.toContain('<strong>')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => savedMain(page)).toBe(`${converted} Beta`)
  await webMenuAction(page, 'Edit', 'Undo')
  await expect.poll(() => savedMain(page)).toBe('Alpha Beta')
  await webMenuAction(page, 'Edit', 'Redo')
  await expect.poll(() => savedMain(page)).toBe(`${converted} Beta`)
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe(`${converted} Beta`)
})

test('keeps real clipboard representations, keyboard focus and errors usable in a narrow dark import dialog', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('tylina.theme', 'dark'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 844 })
  const input = page.getByTestId('document-input-bridge')
  await input.focus()
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(raw).toBeFocused()
  // This is the browser's standard paste event boundary, without Clipboard.read permission.
  await raw.evaluate((element) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Clipboard heading')
    data.setData('text/html', '<h1>Clipboard heading</h1>')
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  await expect(raw).toHaveValue('<h1>Clipboard heading</h1>')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  expect(await dialog.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const format = dialog.getByRole('combobox', { name: 'Format', exact: true })
  const bounds = await format.boundingBox()
  const sourceBounds = await raw.boundingBox()
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(sourceBounds!.y)
  await dialog.getByRole('button', { name: 'Insert', exact: true }).focus()
  await page.keyboard.press('Tab')
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  await raw.fill('#let broken = (')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('typst')
  await expect(dialog.locator('.contentImportStatus-error')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled()
  await page.screenshot({ path: '../../.benchmarks/web-content-import-narrow.png' })
  await raw.focus(); await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(input).toBeFocused()
  expect(await savedMain(page)).toBe('')
})

test('imports Markdown, TeX, MathML, Typst and plain files through their real parsers without changing source on cancellation', async ({ page }) => {
  for (const [name, source] of [
    ['notes.md', '# Imported\n\nA **bold** paragraph with $x^2$.'],
    ['notes.tex', '\\section{Imported}\nA \\textbf{bold} paragraph with $x^2$.'],
    ['notes.mml', '<math xmlns="http://www.w3.org/1998/Math/MathML"><mfrac><mi>x</mi><mn>2</mn></mfrac></math>'],
    ['notes.typ', '= Imported\n\nChinese 中文 $x^2$'],
    ['notes.txt', 'Imported plain text.']
  ]) {
    await webMenuAction(page, 'File', 'Import Content…')
    const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
    await dialog.locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(source) })
    await expect(dialog.getByRole('textbox', { name: 'Content to import' })).toHaveValue(source)
    await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
    await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
    await dialog.getByRole('tab', { name: 'Source', exact: true }).click()
    expect((await dialog.locator('.contentImportConvertedSource').textContent())?.length).toBeGreaterThan(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(await savedMain(page)).toBe('')
  }
})

test('reads the real browser clipboard only from the explicit clipboard action', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
    'text/plain': new Blob(['A real clipboard'], { type: 'text/plain' }),
    'text/html': new Blob(['<p>A <strong>real clipboard</strong></p>'], { type: 'text/html' })
  })]))
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  await dialog.getByRole('button', { name: 'Paste clipboard contents', exact: true }).click()
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  // The native clipboard may add a document envelope; retain it with the exact supplied fragment.
  await expect.poll(() => dialog.getByRole('textbox', { name: 'Content to import' }).inputValue())
    .toContain('<p>A <strong>real clipboard</strong></p>')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await page.screenshot({ path: '../../.benchmarks/web-content-import-desktop.png' })
  await page.keyboard.press('Escape')
  expect(await savedMain(page)).toBe('')
})

test('delayed and unreadable files preserve newer import input and can recover through real compilation', async ({ page }) => {
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function () {
      if (this.name === 'delayed.md') await new Promise<void>((resolve) => { Object.assign(window, { finishImportRead: resolve }) })
      return read.call(this)
    }
  })
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  const file = dialog.locator('input[type="file"]')
  await file.setInputFiles({ name: 'delayed.md', mimeType: 'text/plain', buffer: Buffer.from('Older contents') })
  await expect(dialog.locator('.contentImportSourcePane')).toHaveAttribute('aria-busy', 'true')
  await raw.fill('Keep the original tab.')
  await dialog.getByRole('button', { name: 'New source', exact: true }).click()
  await raw.fill('Keep the new tab.')
  await page.evaluate(() => Reflect.get(window, 'finishImportRead')())
  await expect(raw).toHaveValue('Keep the new tab.')
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await file.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from([0xc0, 0xaf]) })
  await expect(dialog.getByRole('alert')).toContainText('UTF-8')
  await expect(raw).toHaveValue('Keep the new tab.')
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled()
  await page.setViewportSize({ width: 390, height: 844 })
  const alert = (await dialog.getByRole('alert').boundingBox())!, input = (await raw.boundingBox())!
  expect(alert.y + alert.height).toBeLessThanOrEqual(input.y)
  expect(input.height).toBeGreaterThan(30)
  await page.screenshot({ path: '../../.benchmarks/web-content-import-read-error.png' })
  await raw.fill('Recovered source.')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('typst')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect.poll(() => savedMain(page)).toBe('Recovered source.')
})
