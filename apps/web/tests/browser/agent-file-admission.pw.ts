import { expect, test } from '@playwright/test'
import { readToolText } from './fixtures/read-tool-result'

test('Agent files use the embedded FS lazily and cancelled reads leave no stale admission or error banner', async ({ page }) => {
  await page.route('**/agent-files-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/agent-files-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const state = { reads: [] as string[], directories: [] as string[], errors: [] as string[], aborted: false }
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en',
      workspace: { id: 'agent-files', name: 'Lazy files', mainFile: null, files: {} },
      fileSystem: {
        async readDirectory(path: string) {
          state.directories.push(path)
          return path === '' ? [{ name: 'papers', kind: 'directory', version: '1' }]
            : [{ name: 'notes.txt', kind: 'file', version: '1' }, { name: 'slow.txt', kind: 'file', version: '1' }]
        },
        async readFile(path: string, signal: AbortSignal) {
          state.reads.push(path)
          if (path === 'papers/slow.txt') return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => { state.aborted = true; reject(signal.reason) }, { once: true })
          })
          return { bytes: new TextEncoder().encode('\uFEFFOriginal\r\n'), version: '1' }
        }
      },
      async onSave() {}, onError(error: Error) { state.errors.push(error.message) }
    })
    Object.assign(window, { editor, state })
  })
  const call = (name: string, input: object = {}) => page.evaluate(({ name, input }) =>
    (window as any).editor.callTool(name, input), { name, input })
  expect((await call('list')).structuredContent.files).toEqual([{ file: 'papers', kind: 'directory' }])
  expect((await call('list', { path: 'papers' })).structuredContent.files).toHaveLength(2)
  expect(await page.evaluate(() => (window as any).state.reads)).toEqual([])
  const read = (await call('read', { file_path: 'papers/notes.txt' })).structuredContent
  expect(readToolText({ structuredContent: read })).toBe('\uFEFFOriginal')
  expect((await call('edit', { file_path: 'papers/notes.txt',
    old_string: 'Original',
    new_string: 'Changed'
  })).structuredContent.saved).toBe(true)
  expect(readToolText(await call('read', { file_path: 'papers/notes.txt' }))).toBe('\uFEFFChanged')
  await page.evaluate(() => {
    const controller = new AbortController()
    Object.assign(window, { controller, outcome: null })
    void (window as any).editor.callTool('read', { file_path: 'papers/slow.txt' },
      { signal: controller.signal }).then(() => { (window as any).outcome = 'unexpected success' },
      (error: Error) => { (window as any).outcome = error.name })
  })
  await expect.poll(() => page.evaluate(() => (window as any).state.reads)).toEqual(['papers/notes.txt', 'papers/slow.txt'])
  await page.evaluate(() => (window as any).controller.abort())
  await expect.poll(() => page.evaluate(() => (window as any).outcome)).toBe('AbortError')
  await expect.poll(() => page.evaluate(() => (window as any).state.aborted)).toBe(true)
  expect((await call('list', { path: 'papers' })).structuredContent.files)
    .toContainEqual({ file: 'papers/slow.txt', kind: 'unloaded' })
  expect(await page.evaluate(() => (window as any).state.errors)).toEqual([])
  expect(readToolText(await call('read', { file_path: 'papers/notes.txt' }))).toBe('\uFEFFChanged')
  expect((await page.evaluate(() => (window as any).editor.getWorkspace())).files['papers/notes.txt'])
    .toBe('\uFEFFChanged\r\n')
  await page.evaluate(() => (window as any).editor.dispose())
})
