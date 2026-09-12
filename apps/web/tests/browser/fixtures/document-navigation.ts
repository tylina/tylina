import { expect, type Page } from '@playwright/test'
import { savedMain } from '../helpers'

async function clickDocumentText(page: Page) {
  const text = page.locator('.typst-text').first()
  await text.scrollIntoViewIfNeeded()
  const bounds = await text.boundingBox()
  if (!bounds) throw new Error('The compiled document text has no visible bounds')
  // Preview pointer events are owned by the page overlay, not by SVG glyph nodes.
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
}
export async function exerciseDocumentNavigation(page: Page): Promise<void> {
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('Published Tylina. 中文编辑。')
  await expect.poll(() => savedMain(page)).toContain('Published Tylina. 中文编辑。')
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 120_000 })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  for (let index = 0; index < 12; index++) {
    await page.keyboard.insertText(`\nRevision ${index}. abc`)
    for (let character = 0; character < 3; character++) await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.insertText('完成。')
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowDown')
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  }
  await expect.poll(() => savedMain(page)).toContain('Revision 11. 完成。')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await clickDocumentText(page)
  await bridge.focus()
  for (let index = 0; index < 8; index++) {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await page.keyboard.press(key)
  }
  await page.keyboard.insertText(' Navigation works.')
  // Boundary navigation may enter a source surface. Complete its local draft
  // through the visible controls before checking canonical persistence.
  const draftSurfaces = page.locator('[data-testid="source-lens"], [data-testid="document-preamble-area"]')
  await expect.poll(async () => (await savedMain(page))?.includes(' Navigation works.') ||
    (await draftSurfaces.allTextContents()).some((text) => text.includes('Navigation'))).toBe(true)
  const commitLens = page.getByTestId('source-lens-commit')
  if (await page.getByTestId('source-lens').isVisible()) {
    await expect(commitLens).toBeEnabled()
    await commitLens.click()
  }
  if (await page.getByTestId('document-preamble-area').isVisible()) {
    const preview = await page.getByTestId('document-preview').boundingBox()
    if (!preview) throw new Error('The document preview has no visible bounds')
    await page.mouse.click(preview.x + preview.width / 2, preview.y + preview.height - 60)
  }
  await expect(page.getByTestId('source-lens')).toHaveCount(0)
  await expect(page.getByTestId('document-preamble-area')).toHaveCount(0)
  await expect.poll(() => savedMain(page)).toContain(' Navigation works.')
}
