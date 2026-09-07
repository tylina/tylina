import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'
import { verifyImportedSource } from './fixtures/source-admission'

test('opening mixed-line-ending source preserves original bytes and supports source editing, Undo and reload', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await verifyImportedSource(page)
  expect(errors).toEqual([])
  await page.screenshot({ path: '../../.benchmarks/web-source-admission.png' })
})

test('a lazy imported chapter keeps its line endings across file switches and reload', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const main = '#include "chapter.typ"\n'
  const chapter = '\ufeff= Chapter\r\n\n中文.\rTail.\n'
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'Mixed.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({
    'main.typ': strToU8(main), 'chapter.typ': strToU8(chapter)
  })) })
  const savedChapter = async () => Object.entries((await savedWorkspace(page))?.files ?? {})
    .find(([path]) => path.endsWith('/chapter.typ'))?.[1].contents
  await expect.poll(() => savedMain(page)).toBe(main)
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  if (!await page.getByTestId('workspace-sidebar').isVisible()) {
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click()
  }
  await page.locator('.workspaceFileButton').filter({ hasText: 'chapter.typ' }).click()
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('Added')
  await expect.poll(savedChapter).toBe(chapter + 'Added')
  await page.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click()
  await page.locator('.workspaceFileButton').filter({ hasText: 'chapter.typ' }).click()
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(savedChapter).toBe(chapter)
  await page.reload()
  await expect(source).toBeVisible()
  await expect.poll(savedChapter).toBe(chapter)
  await expect.poll(() => savedMain(page)).toBe(main)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

test('deleting between CR and LF keeps the source view, compilation and Undo usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const source = 'A\rX\nB\rY\nC'
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'joining.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect.poll(() => savedMain(page)).toBe(source)
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Delete')
  await expect.poll(() => savedMain(page)).toBe('A\r\nB\rY\nC')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => savedMain(page)).toBe(source)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => savedMain(page)).toBe('A\r\nB\rY\nC')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('Continued')
  await expect.poll(() => savedMain(page)).toBe('A\r\nB\rY\nCContinued')
})

for (const empty of [false, true]) test(`plain text files open in Split from Document (empty=${empty}) and preserve independent Undo`, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
  })
  await page.goto('/')
  const main = empty ? '' : 'Main document.'
  const notes = 'Notes 中文\r\nSecond line.'
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'Text.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({
    'main.typ': strToU8(main), 'notes.txt': strToU8(notes)
  })) })
  await expect.poll(() => savedMain(page)).toBe(main)
  await expect(page.locator('.typst-doc')).toBeVisible()
  const input = page.getByTestId('document-input-bridge')
  if (empty) {
    await input.focus()
  } else {
    const text = await page.locator('.typst-text').first().boundingBox()
    await page.mouse.click(text!.x + 5, text!.y + text!.height / 2)
    await page.keyboard.insertText('Edited ')
    await expect.poll(() => savedMain(page)).toContain('Edited ')
  }
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  if (!await page.getByTestId('workspace-sidebar').isVisible()) await page.getByRole('button', { name: 'Sidebar', exact: true }).click()
  await page.locator('.workspaceFileButton').filter({ hasText: 'notes.txt' }).click()
  const source = page.getByTestId('monaco-source-editor')
  await expect(source).toBeVisible()
  await expect(source).toContainText('Notes')
  const savedNotes = async () => Object.entries((await savedWorkspace(page))?.files ?? {})
    .find(([path]) => path.endsWith('/notes.txt'))?.[1].contents
  const preservedMain = await savedMain(page)
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText(' Added')
  await expect.poll(savedNotes).toBe(notes + ' Added')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(savedNotes).toBe(notes)
  expect(await savedMain(page)).toBe(preservedMain)
  await page.reload()
  await expect(source).toContainText('Notes')
  await expect(page.locator('.typst-doc')).toBeVisible()
})
