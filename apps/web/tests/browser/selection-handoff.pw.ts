import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { savedMain } from './helpers'
import { verifySelectionHandoff } from './fixtures/selection-handoff'
import { observeDocumentNavigation } from './fixtures/navigation-observer'

for (const delay of [0, 500]) test(`selection Lens retains immediate text with ${delay}ms delayed selection feedback`, async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const observation = await observeDocumentNavigation(page, delay, ['sourceRangeToRenderedSelectionBoxes'])
  try {
    await page.goto('./')
    await verifySelectionHandoff(page)
    if (delay) expect((await observation()).delayed).toBeGreaterThan(0)
  } catch (error) {
    const path = info.outputPath('navigation-events.json')
    await writeFile(path, JSON.stringify(await observation(), null, 2))
    await info.attach('navigation-events', { contentType: 'application/json', path })
    throw error
  }
})

test('selection Lens waits for native IME composition to finish before taking focus', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await observeDocumentNavigation(page, 500, ['sourceRangeToRenderedSelectionBoxes'])
  await page.goto('./')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  const original = 'A document for selection.'
  await page.keyboard.insertText(original)
  await expect.poll(() => savedMain(page)).toBe(original)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Enter')
  const input = await page.context().newCDPSession(page)
  try {
    await input.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
    const lens = page.getByTestId('source-lens-monaco-editor')
    await expect(lens).toBeVisible()
    await expect(bridge).toBeFocused()
    await expect.poll(() => savedMain(page)).toBe(original)
    await input.send('Input.insertText', { text: '测试' })
    await expect(lens.getByRole('textbox', {
      name: 'Editor content',
      exact: true
    })).toBeFocused()
    await expect(lens).toContainText('测试')
    await page.keyboard.insertText(' next')
    await expect(lens).toContainText('测试 next')
    await page.getByTestId('source-lens-commit').click()
    await expect.poll(() => savedMain(page)).toBe('A document for selection测试 next')
  } finally { await input.detach() }
})

test('pending selection activation accepts native paste and discards cancelled input', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await observeDocumentNavigation(page, 500, ['sourceRangeToRenderedSelectionBoxes'])
  await page.goto('./')
  await page.getByTestId('document-input-bridge').focus()
  const original = 'A document for selection.'
  await page.keyboard.insertText(original)
  await expect.poll(() => savedMain(page)).toBe(original)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.evaluate(() => navigator.clipboard.writeText('Paste'))
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+v')
  await page.keyboard.press('Backspace')
  const lens = page.getByTestId('source-lens-monaco-editor')
  await expect(lens).toContainText('Past')
  await page.keyboard.press('Escape')
  await expect(lens).not.toBeVisible()
  await expect.poll(() => savedMain(page)).toBe(original)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Next')
  await expect(lens).toContainText('Next')
  await expect(lens).not.toContainText('Past')
  await page.screenshot({ path: '../../.benchmarks/web-selection-handoff.png' })
  await page.getByTestId('source-lens-commit').click()
  await expect.poll(() => savedMain(page)).toBe('A document for selectionNext')
})

test('mounted Lens owns native IME without replay through the Document bridge', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await verifySelectionHandoff(page)
  await page.keyboard.press('Enter')
  const lens = page.getByTestId('source-lens-monaco-editor')
  await expect(lens).toBeVisible()
  await lens.getByRole('textbox', { name: 'Editor content', exact: true }).focus()
  await page.keyboard.press('ControlOrMeta+a')
  const input = await page.context().newCDPSession(page)
  try {
    await input.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
    await input.send('Input.insertText', { text: '测试' })
    await input.send('Input.insertText', { text: ' next' })
    await expect(lens).toContainText('测试 next')
    await expect.poll(() => savedMain(page)).toBe('A document for selection.')
    await page.getByTestId('source-lens-commit').click()
    await expect.poll(() => savedMain(page)).toBe('A document for selection测试 next')
  } finally { await input.detach() }
})
