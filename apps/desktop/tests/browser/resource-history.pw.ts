import { expect, test } from '@playwright/test'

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
