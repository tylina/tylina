import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readToolText } from './fixtures/read-tool-result'

const embedSdk = process.env.TYLINA_WEB_PRODUCTION === '1' ? '/tylina-embed.js'
  : `/@fs/${fileURLToPath(new URL('../../../../packages/embed/src/index.ts', import.meta.url))}`

test('Agent files use the embedded FS lazily and cancelled reads leave no stale admission or error banner', async ({ page }) => {
  await page.route('**/agent-files-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/agent-files-host')
  await page.evaluate(async (sdk) => {
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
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
  }, embedSdk)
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
  })).structuredContent).toMatchObject({
    saved: true,
    compileCheck: 'unavailable-no-main'
  })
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

test('Web Agent edits preflight the real main document before committing', async ({ page }) => {
  await page.route('**/agent-compile-gate-host', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>'
  }))
  await page.goto('/agent-compile-gate-host')
  await page.evaluate(async (sdk) => {
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: {
        id: 'agent-compile-gate',
        name: 'Compile gate',
        mainFile: 'main.typ',
        files: { 'main.typ': '= Valid\n\nText.\n' }
      },
      async onSave() {}
    })
    Object.assign(window, { editor })
  }, embedSdk)
  const embedded = page.frameLocator('#editor iframe')
  await expect(embedded.locator('.typst-doc').first()).toBeVisible({ timeout: 30_000 })
  const call = (input: object) => page.evaluate(async (value) => {
    try {
      return { result: await (window as any).editor.callTool('edit', value) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }, input)

  const rejected = await call({
    file_path: 'main.typ',
    old_string: 'Text.',
    new_string: '#let x ='
  })
  expect(rejected.error).toContain('would make the current main document fail to compile')
  expect((await page.evaluate(() => (window as any).editor.getWorkspace())).files['main.typ'])
    .toBe('= Valid\n\nText.\n')

  const intermediate = await call({
    file_path: 'main.typ',
    old_string: 'Text.',
    new_string: '#let y =',
    allow_compile_errors: true
  })
  expect(intermediate.result.structuredContent.applied).toBe(true)
  expect(intermediate.result.structuredContent.compileCheck).toBe('skipped-explicitly')
  expect((await page.evaluate(() => (window as any).editor.getWorkspace())).files['main.typ'])
    .toBe('= Valid\n\n#let y =\n')

  const repaired = await call({
    file_path: 'main.typ',
    old_string: '#let y =',
    new_string: 'Text.'
  })
  expect(repaired.result.structuredContent.applied).toBe(true)
  expect(repaired.result.structuredContent.compileCheck).toBe('passed')
  expect((await page.evaluate(() => (window as any).editor.getWorkspace())).files['main.typ'])
    .toBe('= Valid\n\nText.\n')
  await page.evaluate(() => (window as any).editor.dispose())
})
