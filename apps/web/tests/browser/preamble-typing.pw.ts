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

test('Document boundary triggers stay in a local Lens instead of opening Preamble', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()

  for (const trigger of ['$', '#']) {
    await page.keyboard.type(trigger)
    const lens = page.getByTestId('source-lens')
    await expect(lens).toBeVisible()
    await expect(page.getByTestId('document-preamble-area')).toHaveCount(0)
    await expect(page.locator('[data-preamble-open-suggestion]')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toBe('')
    await page.keyboard.press('Escape')
    await expect(lens).toHaveCount(0)
    await expect(bridge).toBeFocused()
  }

  await page.keyboard.insertText('Body.')
  await expect.poll(() => savedMain(page)).toBe('Body.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-preamble-open-suggestion]')).toBeVisible()
  await page.keyboard.type('$')
  await expect(page.getByTestId('source-lens')).toBeVisible()
  await expect(page.getByTestId('document-preamble-area')).toHaveCount(0)
  await expect(page.locator('[data-preamble-open-suggestion]')).toHaveCount(0)
  await expect.poll(() => savedMain(page)).toBe('Body.')
})

test('Typst-native math Lens preserves plain symbol names and native editing keys', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()

  await page.keyboard.type('$')
  const lens = page.getByTestId('source-lens')
  const editor = page.getByTestId('source-lens-monaco-editor')
  await expect(lens).toHaveCount(1)
  await expect(editor).toBeVisible()
  await expect(page.getByTestId('source-selection-box')).toHaveCount(0)
  await expect(editor.locator('.native-edit-context')).toHaveCSS(
    'caret-color',
    'rgba(0, 0, 0, 0)'
  )
  await expect(editor.locator('.cursors-layer > .cursor')).toHaveCount(1)

  await page.keyboard.type('alpha + beta')
  await expect(editor).toContainText('$alpha + beta$')
  await expect(editor.getByRole('textbox', {
    name: 'Editor content',
    exact: true
  })).toBeFocused()
  await expect.poll(() => savedMain(page)).toBe('')

  for (let index = 0; index < 4; index++) await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.type('gamma')
  await expect(editor).toContainText('$alpha + gamma$')
  for (let index = 0; index < 5; index++) await page.keyboard.press('Backspace')
  await expect(editor).toContainText('$alpha + $')
  await page.keyboard.type('beta')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await expect(editor).toContainText('$alpha + beta$')

  const commit = page.getByTestId('source-lens-commit')
  await expect(commit).toBeEnabled()
  await commit.click()
  await expect(lens).toHaveCount(0)
  await expect.poll(() => savedMain(page)).toBe('$alpha + beta$')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

test('Up asks before crossing from the first Document line into Preamble', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.insertText('Body.')
  await expect.poll(() => savedMain(page)).toBe('Body.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')

  await page.keyboard.press('ArrowUp')
  const suggestion = page.locator('[data-preamble-open-suggestion]')
  await expect(suggestion).toBeVisible()
  await expect(page.getByTestId('document-preamble-area')).toHaveCount(0)
  await expect(bridge).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(suggestion).toHaveCount(0)
  await expect(page.getByTestId('document-preamble-area')).toBeVisible()
  await expect.poll(() => savedMain(page)).toBe('Body.')
})

test('repeated Shift+Up selects the first body line before offering Preamble', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const source = '#let x = 1\n\ntest'
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({
    name: 'main.typ',
    mimeType: 'text/plain',
    buffer: Buffer.from(source)
  })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')

  const text = page.locator('.typst-text').last()
  const bounds = await text.boundingBox()
  if (!bounds) throw new Error('the body text has no rendered bounds')
  await page.mouse.click(bounds.x + bounds.width - 1, bounds.y + bounds.height / 2)
  const bridge = page.getByTestId('document-input-bridge')
  await expect(bridge).toBeFocused()
  const caret = page.locator('[data-testid="source-caret"][data-primary="true"]')
  await expect(caret).toHaveCount(1)
  await expect(caret).toHaveAttribute('data-mapping-pending', 'false')

  await page.evaluate(() => navigator.clipboard.writeText('not selected'))
  await page.keyboard.press('Shift+ArrowUp')
  await expect(page.getByTestId('source-selection-box')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+c')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('test')

  await page.keyboard.press('Shift+ArrowUp')
  const suggestion = page.locator('[data-preamble-open-suggestion]')
  await expect(suggestion).toBeVisible()
  await expect(page.getByTestId('document-preamble-area')).toHaveCount(0)
  await expect(bridge).toBeFocused()
  await page.keyboard.press('ControlOrMeta+c')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('test')
})

test('Preamble entry stays confirm-first by default and can be made automatic', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.insertText('Body.')
  await expect.poll(() => savedMain(page)).toBe('Body.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('button', { name: 'Editing & Input', exact: true }).click()
  const automatic = settings.getByRole('switch', {
    name: 'Automatically enter Preamble',
    exact: true
  })
  await expect(automatic).toHaveAttribute('aria-checked', 'false')
  await automatic.click()
  await expect(automatic).toHaveAttribute('aria-checked', 'true')
  await settings.locator('.appSettingsClose').click()

  await bridge.focus()
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-preamble-open-suggestion]')).toHaveCount(0)
  await expect(page.getByTestId('document-preamble-area')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(() => savedMain(page)).toBe('Body.')

  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const restoredSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await restoredSettings.getByRole('button', { name: 'Editing & Input', exact: true }).click()
  await expect(restoredSettings.getByRole('switch', {
    name: 'Automatically enter Preamble',
    exact: true
  })).toHaveAttribute('aria-checked', 'true')
})

test('Down leaves Preamble with an immediately mapped Document caret', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const source = '#let x = 1\n\ntest'
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({
    name: 'main.typ',
    mimeType: 'text/plain',
    buffer: Buffer.from(source)
  })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')

  await webMenuAction(page, 'Display', 'Toggle Preamble Area')
  const preamble = page.getByTestId('document-preamble-area')
  await expect(preamble).toBeVisible()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('ArrowDown')

  await expect(preamble).toHaveCount(0)
  await expect(page.getByTestId('document-input-bridge')).toBeFocused()
  const caret = page.locator('[data-testid="source-caret"][data-primary="true"]')
  await expect(caret).toHaveCount(1)
  await expect(caret).toHaveAttribute('data-mapping-pending', 'false')
  await expect.poll(() => savedMain(page)).toBe(source)
})
