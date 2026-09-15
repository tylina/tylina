import { test, expect } from '@playwright/test'
import { savedMain, downloadMain, webMenuAction } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
})

test('Source accepts real Tinymist completion and compiles the resulting source', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'main.typ', mimeType: 'text/plain', buffer: Buffer.from('#let browser_completion = 42\n#bro') })
  await expect.poll(() => savedMain(page)).toContain('#let browser_completion = 42')
  // A failed first compile opens Source for recovery automatically.
  await expect(page.getByRole('button', { name: 'Split', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.press('Control+Space')
  const option = page.getByRole('option').filter({ hasText: 'browser_completion' })
  await expect(option).toBeVisible({ timeout: 30_000 })
  await option.click()
  await page.keyboard.press('Enter')
  await expect.poll(() => savedMain(page)).toContain('#browser_completion')
  await expect(page.locator('.typst-doc')).toBeVisible()
  expect(errors).toEqual([])
})

test('Document input, source undo/redo, saved ZIP, and refresh preserve the same source', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('Hello, browser. 中文。')
  await expect.poll(() => savedMain(page)).toContain('Hello, browser. 中文。')
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nSource tail.')
  await expect.poll(() => savedMain(page)).toContain('Source tail.')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => savedMain(page)).not.toContain('Source tail.')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(() => savedMain(page)).toContain('Source tail.')
  const sourceBeforeRefresh = await savedMain(page)
  const exported = await downloadMain(page)
  expect(exported).toBe(sourceBeforeRefresh)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Split', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => savedMain(page)).toBe(sourceBeforeRefresh)
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: '../../.benchmarks/web-writing.png' })
  expect(errors).toEqual([])
})

test('Document caret follows the visible glyph after markup escapes', async ({ page }) => {
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('A')
  await expect.poll(() => savedMain(page)).toBe('A')
  const beforeLessThan = await settledPrimaryCaretLeft(page)

  await page.keyboard.insertText('\\<')
  const afterLessThanSource = `A${'\\'.repeat(3)}<`
  await expect.poll(() => savedMain(page)).toBe(afterLessThanSource)
  const afterLessThan = await settledPrimaryCaretLeft(page)
  expect(afterLessThan).toBeGreaterThan(beforeLessThan)

  await page.keyboard.insertText('B')
  await expect.poll(() => savedMain(page)).toBe(`${afterLessThanSource}B`)
  const beforeBacktick = await settledPrimaryCaretLeft(page)

  await page.keyboard.insertText('\\`')
  const afterBacktickSource = `${afterLessThanSource}B${'\\'.repeat(3)}\``
  await expect.poll(() => savedMain(page)).toBe(afterBacktickSource)
  const afterBacktick = await settledPrimaryCaretLeft(page)
  expect(afterBacktick).toBeGreaterThan(beforeBacktick)
})

test('Document pair-exit caret follows the visible inline raw marker', async ({ page }) => {
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('test')
  await expect.poll(() => savedMain(page)).toBe('test')

  for (let index = 0; index < 4; index++) {
    await page.keyboard.press('Shift+ArrowLeft')
  }
  await webMenuAction(page, 'Format', 'Raw Text')
  await expect.poll(() => savedMain(page)).toBe('`test`')

  await bridge.focus()
  await page.keyboard.press('ArrowRight')
  const caret = page.locator(
    '[data-testid="source-caret"][data-primary="true"]'
  )
  await expect(caret).toHaveCount(1)
  await expect(caret).toHaveAttribute('data-mapping-pending', 'false')

  const caretBounds = await caret.boundingBox()
  const renderedText = page.locator('.typst-text')
  await expect(renderedText).not.toHaveCount(0)
  const renderedRight = await renderedText
    .evaluateAll((elements) => Math.max(...elements.map((element) => {
      const bounds = element.getBoundingClientRect()
      return bounds.right
    })))
  if (!caretBounds) throw new Error('the projected raw caret has no bounds')
  expect(caretBounds.x).toBeGreaterThan(renderedRight - 1)
})

test('Shift+Up selects to the start of the first visual line', async ({ page }) => {
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('test')
  await expect.poll(() => savedMain(page)).toBe('test')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')

  await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.insertText('selected')

  await expect.poll(() => savedMain(page)).toBe('selected')
})

test('Shift+Up selects a first-line inline formula as one Typst structure', async ({ page }) => {
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.type('$')
  await page.keyboard.type('x')
  await page.getByTestId('source-lens-commit').click()
  await expect.poll(() => savedMain(page)).toBe('$x$')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')

  await page.keyboard.press('Shift+ArrowUp')

  await expect(page.getByTestId('source-selection-box')).not.toHaveCount(0)
  await page.keyboard.insertText('selected')
  await expect.poll(() => savedMain(page)).toBe('selected')
})

test('Chinese font loading keeps Source editable and compiles its latest revision', async ({ page }) => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let downloads = 0
  for (const suffix of ['otf', 'ttf', 'ttc']) {
    await page.route(`**/*.${suffix}`, async (route) => { downloads++; await gate; await route.continue() })
  }
  try {
    await page.goto('/')
    const picker = page.waitForEvent('filechooser')
    await webMenuAction(page, 'File', 'Open…')
    await (await picker).setFiles({ name: 'main.typ', mimeType: 'text/plain',
      buffer: Buffer.from('#set text(font: "Noto Serif CJK SC")\n= 中文字体\n\n$ sum_(i=1)^n i $') })
    await page.getByRole('button', { name: 'Split', exact: true }).click()
    await expect.poll(() => downloads).toBeGreaterThan(0)
    await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('\n\n下载期间继续输入。')
    await expect.poll(() => savedMain(page)).toContain('下载期间继续输入。')
    release()
    await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('#web-notice')).toBeHidden()
  } finally { release() }
})

test('failed IndexedDB writes keep edits available for ZIP recovery and prevent closing', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('Saved before quota.')
  await expect.poll(() => savedMain(page)).toBe('Saved before quota.')
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  // Inject a write failure at the IndexedDB boundary; reads and committed data remain real.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    Object.defineProperty(IDBObjectStore.prototype, Symbol.for('tylina-test-original-put'), { value: put, configurable: true })
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === 'workspaces') throw new DOMException('The quota has been exceeded', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nRecovery copy after quota.')
  await expect(page.locator('#web-notice')).toContainText('Browser storage is full')
  expect(await savedMain(page)).toBe('Saved before quota.')
  const guarded = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(guarded).toBe(true)
  await page.locator('.web-brand').click()
  expect(new URL(page.url()).origin).toBe('http://127.0.0.1:4181')
  await expect(page.locator('#web-notice')).toContainText('Browser storage is full')
  expect(await downloadMain(page)).toBe('Saved before quota.\n\nRecovery copy after quota.')
  await page.evaluate(() => {
    const key = Symbol.for('tylina-test-original-put')
    IDBObjectStore.prototype.put = Reflect.get(IDBObjectStore.prototype, key)
    Reflect.deleteProperty(IDBObjectStore.prototype, key)
  })
  await page.locator('.workspaceSaveNotice').getByRole('button', { name: 'Retry', exact: true }).click()
  await expect.poll(() => savedMain(page)).toBe('Saved before quota.\n\nRecovery copy after quota.')
  await expect(page.locator('.workspaceSaveNotice')).toBeHidden()
  await expect(page.locator('#web-notice')).toBeHidden()
})

test('returning to the website saves the latest input and Back restores the local document', async ({ page }) => {
  await page.goto('/')
  const input = page.getByTestId('document-input-bridge')
  await input.waitFor(); await input.focus()
  await page.keyboard.insertText('A local document before leaving.')
  await page.route('https://tylina.github.io/', (route) => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><title>Tylina website</title><h1>Tylina website</h1>' }))
  await page.locator('.web-brand').click()
  await expect(page).toHaveURL('https://tylina.github.io/')
  await page.goBack()
  await expect.poll(() => savedMain(page)).toBe('A local document before leaving.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

async function settledPrimaryCaretLeft(page: import('@playwright/test').Page): Promise<number> {
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  const caret = page.locator(
    '[data-testid="source-caret"][data-primary="true"]'
  )
  await expect(caret).toHaveCount(1)
  await expect(caret).toHaveAttribute('data-mapping-pending', 'false')
  return caret.evaluate((element) => Number.parseFloat((element as HTMLElement).style.left))
}
