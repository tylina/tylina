import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

for (const lineEnding of ['\n', '\r\n']) {
test(`Document formats ${JSON.stringify(lineEnding)} its canonical source through Tinymist and preserves one-step undo`, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  const source = '#let title="Document"\n#text(size:12pt)[Hello]\n\n#title'.replaceAll('\n', lineEnding)
  await (await picker).setFiles({ name: 'Format.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.locator('.typst-doc')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Split', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await webMenuAction(page, 'Format', 'Format Document')
  await expect.poll(() => savedMain(page)).toContain('#let title = "Document"')
  await expect.poll(() => savedMain(page)).toContain('size: 12pt')
  const formatted = await savedMain(page)
  expect(formatted!.includes('\r\n')).toBe(lineEnding === '\r\n')
  if (lineEnding === '\r\n') expect(formatted!.replaceAll('\r\n', '').includes('\n')).toBe(false)
  await webMenuAction(page, 'Edit', 'Undo')
  await expect.poll(() => savedMain(page)).toBe(source)
  await webMenuAction(page, 'Edit', 'Redo')
  await expect.poll(() => savedMain(page)).toBe(formatted)
  await expect(page.locator('.typst-doc')).toBeVisible()
})
}

test('formatting retains the Document caret between separate whitespace edits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  const source = '#let one=1\nText\n#let two=2'
  await (await picker).setFiles({ name: 'Caret.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.locator('.typst-doc')).toBeVisible()
  // Click the fixture's visible paragraph and move to its end through Document navigation.
  await page.mouse.click(200, 215)
  await expect(page.getByTestId('document-input-bridge')).toBeVisible()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await webMenuAction(page, 'Format', 'Format Document')
  await expect.poll(() => savedMain(page)).toContain('#let one = 1')
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('X')
  await expect.poll(() => savedMain(page)).toContain('\nTextX\n')
  await expect.poll(() => savedMain(page)).toContain('#let two = 2')
})
