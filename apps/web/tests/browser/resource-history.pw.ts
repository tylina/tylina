import { expect, test } from '@playwright/test'

test('image paste can be undone before the first successful save without publishing orphan resources', async ({ page }) => {
  await page.route('**/paste-resource-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><div id="editor" style="height:100vh"></div>' }))
  await page.goto('/paste-resource-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const state = { failSave: true, saves: [] as any[] }
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'Paste', mainFile: 'main.typ', files: { 'main.typ': '= Before paste\n\n' } },
      async onSave(workspace: any) {
        if (state.failSave) throw new Error('Save temporarily unavailable')
        state.saves.push(workspace)
      }
    })
    Object.assign(window, { editor, state })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).editor.callTool('tylina', { command, args }), { command, args })
  const read = async () => (await call('file.read', { file: 'main.typ' })).structuredContent.text
  await call('view.set', { target: 'mode', value: 'split' })
  const source = frame.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await source.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 12; canvas.height = 12
    canvas.getContext('2d')!.fillRect(0, 0, 12, 12)
    const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c => c.charCodeAt(0))
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], 'paste.png', { type: 'image/png' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect.poll(read).toContain('#image(')
  const withImage = await page.evaluate(() => (window as any).editor.getWorkspace())
  expect(Object.keys(withImage.resources)).toHaveLength(1)
  expect((await call('workspace.save')).structuredContent.saved).toBe(false)
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(read).toBe('= Before paste\n\n')
  expect(await page.evaluate(() => (window as any).state.saves)).toEqual([])
  await page.evaluate(() => { (window as any).state.failSave = false })
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  expect(await page.evaluate(() => Object.keys((window as any).state.saves.at(-1).resources ?? {}))).toEqual([])
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(read).toContain('#image(')
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  const restored = await page.evaluate(() => (window as any).editor.getWorkspace())
  expect(restored.resources).toEqual(withImage.resources)
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await page.screenshot({ path: '../../.benchmarks/web-paste-before-save.png' })
  await page.evaluate(() => (window as any).editor.dispose())
})

test('resource-only workspaces preserve exact bytes through failed saves, Undo, Redo and subsequent WASM compilation', async ({ page }) => {
  await page.route('**/resource-history-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/resource-history-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), (value) => value.charCodeAt(0))
    const state = { failSave: false, saves: [] as any[] }
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'Images', mainFile: null, files: {}, resources: { 'pixel.png': png } },
      async onSave(workspace: any, context: any) {
        if (state.failSave) throw new Error('Test save unavailable')
        state.saves.push({ workspace, removals: context.removals })
      }
    })
    Object.assign(window, { editor, state })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('workspace-empty-document')).toBeVisible({ timeout: 30_000 })
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).editor.callTool('tylina', { command, args }), { command, args })
  const original = (await call('file.read', { file: 'pixel.png' })).structuredContent
  await page.evaluate(() => { (window as any).state.failSave = true })
  const deleted = await call('file.delete', { files: [{ file: 'pixel.png', expectedSha256: original.sha256 }] })
  expect(deleted.structuredContent).toMatchObject({ applied: true, saved: false })
  expect((await call('file.list')).structuredContent.files).toEqual([])
  await frame.getByTestId('workspace-empty-document').click()
  await page.keyboard.press('ControlOrMeta+Z')
  expect((await call('file.read', { file: 'pixel.png' })).structuredContent.sha256).toBe(original.sha256)
  expect((await call('editor.state')).structuredContent.mainFile).toBeNull()
  await page.evaluate(() => { (window as any).state.failSave = false })
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  expect((await call('file.list')).structuredContent.files).toEqual([])
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  expect(await page.evaluate(() => (window as any).state.saves.at(-1).removals.removedFiles)).toEqual(['pixel.png'])
  await page.keyboard.press('ControlOrMeta+Z')
  expect((await call('file.read', { file: 'pixel.png' })).structuredContent.sha256).toBe(original.sha256)
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  expect((await call('file.write', { file: 'main.typ', contents: '#image("pixel.png", width: 1cm)', expectedSha256: null })).isError).not.toBe(true)
  expect((await call('document.setMain', { file: 'main.typ' })).isError).not.toBe(true)
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await expect(frame.locator('.typst-doc')).toBeVisible()
  await page.screenshot({ path: '../../.benchmarks/web-resource-history.png' })
  await page.evaluate(() => (window as any).editor.dispose())
})
