import { expect, test } from '@playwright/test'
import { readToolText } from './fixtures/read-tool-result'

test('a narrow file drawer preserves double-click main selection after opening Source', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 800 })
  await page.route('**/mainless-drawer-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/mainless-drawer-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', locale: 'en',
      workspace: { id: 'mainless-drawer', name: 'Notes', mainFile: null, files: { 'main.typ': 'A real document.' } },
      async onSave() {}
    })
    Object.assign(window, { editor })
  })
  const frame = page.frameLocator('#editor iframe')
  const file = frame.getByTitle('main.typ', { exact: true })
  await expect(file).toBeVisible()
  await file.dblclick()
  await expect.poll(() => page.evaluate(async () => (await (window as any).editor.getWorkspace()).mainFile)).toBe('main.typ')
  await expect(frame.locator('.typst-doc')).toBeVisible({ timeout: 30_000 })
})

test('a workspace without main supports human Source edits, per-file Undo and live Agent selection', async ({ page }) => {
  await page.route('**/mainless-source-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/mainless-source-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const errors: string[] = []
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { id: 'mainless-source', name: 'Notes', mainFile: null,
        files: { 'notes.txt': 'Notes 中文\r\nSecond line.', 'other.txt': 'Other notes.' } },
      async onSave() {}, onError(error: Error) { errors.push(error.message) }
    })
    Object.assign(window, { editor, errors })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('workspace-empty-document')).toBeVisible({ timeout: 30_000 })
  await frame.locator('.workspaceFileButton').filter({ hasText: 'notes.txt' }).click()
  const source = frame.getByTestId('monaco-source-editor')
  await expect(source).toBeVisible()
  await expect(source).toContainText('Notes')
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).editor.callTool('tylina', { command, args }), { command, args })
  const read = async (path: string) => readToolText(await page.evaluate((path) =>
    (window as any).editor.callTool('read', { file_path: path }), path))
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText(' Added')
  await expect.poll(() => read('notes.txt')).toBe('Notes 中文\nSecond line. Added')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => read('notes.txt')).toBe('Notes 中文\nSecond line.')
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => read('notes.txt')).toBe('Notes 中文\nSecond line. Added')
  await page.keyboard.press('ControlOrMeta+A')
  expect((await call('editor.state')).structuredContent).toMatchObject({ mainFile: null, activeFile: 'notes.txt',
    surface: 'source', selectionStatus: 'available', selection: { text: 'Notes 中文\r\nSecond line. Added' } })
  await frame.locator('.workspaceFileButton').filter({ hasText: 'other.txt' }).click()
  await expect(source).toContainText('Other notes.')
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText(' Two')
  await expect.poll(() => read('other.txt')).toBe('Other notes. Two')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => read('other.txt')).toBe('Other notes.')
  expect(await read('notes.txt')).toBe('Notes 中文\nSecond line. Added')
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  const saved = await page.evaluate(() => (window as any).editor.getWorkspace())
  expect(saved.mainFile).toBeNull()
  expect(saved.files).toEqual({ 'notes.txt': 'Notes 中文\r\nSecond line. Added', 'other.txt': 'Other notes.' })
  await page.screenshot({ path: '../../.benchmarks/web-mainless-source.png' })
  expect((await page.evaluate(() => (window as any).editor.callTool('write', { file_path: 'main.typ',
    content: 'A real document.'
  }))).isError).not.toBe(true)
  expect((await call('document.setMain', { file: 'main.typ' })).isError).not.toBe(true)
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await expect(frame.locator('.typst-doc')).toBeVisible()
  expect(await page.evaluate(() => (window as any).errors)).toEqual([])
  await page.evaluate(() => (window as any).editor.dispose())
})
