import { expect, test } from '@playwright/test'

test('WASM reads computed dependencies through the host without importing unrelated repository files', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Uses distributed embedding assets')
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/filesystem-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/filesystem-host')
  await page.evaluate(async () => {
    const sdkUrl = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdkUrl)
    const files: Record<string, string> = {
      'main.typ': '#include "chapter.typ"',
      'chapter.typ': '#let directory = "data"\n#read(directory + "/value.txt")',
      'data/value.txt': 'Loaded from the host filesystem. 中文。',
    }
    const reads: string[] = [], saves: unknown[] = []
    const embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', theme: 'light', locale: 'en', tools: true,
      workspace: { name: 'Host filesystem', mainFile: null,
        files: {},
        filePaths: ['main.typ', 'chapter.typ', 'data/value.txt', 'unrelated.bin'], folders: ['data'] },
      fileSystem: { async readFile(path: string) {
        reads.push(path)
        if (path === 'unrelated.bin') throw new Error('Unrelated files must never load')
        return files[path] === undefined ? null : { bytes: new TextEncoder().encode(files[path]), version: 'disk-v1' }
      } },
      async onSave(workspace: unknown) { saves.push(workspace) },
    })
    Object.assign(window, { embedding, filesystemReads: reads, filesystemSaves: saves })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTitle('main.typ', { exact: true })).toBeVisible({ timeout: 30_000 })
  // A connected Agent can choose a main before any document bytes have entered the editor.
  const main = await page.evaluate(() => (window as any).embedding.callTool('tylina_set_main_file', { file: 'main.typ' }))
  expect(main.isError, JSON.stringify(main)).not.toBe(true)
  await expect(frame.locator('.typst-doc')).toBeVisible({ timeout: 90_000 })
  await expect.poll(() => page.evaluate(() => (window as any).filesystemReads)).toEqual(['main.typ', 'chapter.typ', 'data/value.txt'])
  const validated = await page.evaluate(() => (window as any).embedding.callTool('tylina_validate_document', {}))
  expect(validated.isError, JSON.stringify(validated)).not.toBe(true)
  const snapshot = await page.evaluate(async () => (window as any).embedding.getWorkspace())
  expect(snapshot.files['data/value.txt']).toContain('中文')
  expect(snapshot.filePaths).toContain('unrelated.bin')
  expect(snapshot.resources['unrelated.bin']).toBeUndefined()
  // Exercise the live tool surface too: all three requested export formats are supported.
  for (const format of ['pdf', 'png', 'svg']) {
    const result = await page.evaluate(async (format) => (window as any).embedding.callTool('tylina_export_document', {
      format, destination: format === 'pdf' ? 'exports/document.pdf' : `exports/${format}`, ppi: 48,
    }), format)
    expect(result.isError, JSON.stringify(result)).not.toBe(true)
  }
  const exported = await page.evaluate(async () => (window as any).embedding.getWorkspace())
  const resources = Object.keys(exported.resources)
  expect(resources.some((path) => path.endsWith('.pdf'))).toBe(true)
  expect(resources.some((path) => path.endsWith('.png'))).toBe(true)
  expect([...resources, ...Object.keys(exported.files)].some((path) => path.endsWith('.svg'))).toBe(true)
  expect(exported.filePaths).toContain('unrelated.bin')
  await page.screenshot({ path: '.benchmarks/embedding-host-files.png' })
  await page.evaluate(() => (window as any).embedding.dispose())
  expect(errors).toEqual([])
})
