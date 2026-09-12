import { expect, test } from '@playwright/test'

test('embedded file browsing discovers only opened directories and sends explicit removals', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Uses distributed embedding assets')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/directory-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/directory-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const listings: string[] = [], reads: string[] = [], saves: unknown[] = [], hostErrors: string[] = []
    const tree = {
      '': [{ name: 'chapters', kind: 'directory' }, { name: 'archive', kind: 'directory' }],
      chapters: [{ name: 'part.typ', kind: 'file' }, { name: 'nested', kind: 'directory' }],
      'chapters/nested': [{ name: 'note.txt', kind: 'file' }]
    }
    const paused = new Promise<void>((resolve) => { (window as any).releaseDirectory = resolve })
    const embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', locale: 'en', theme: 'light', tools: true,
      onError: (error: Error) => hostErrors.push(error.message),
      workspace: { name: 'Large workspace', mainFile: null, files: {}, filePaths: [], folders: [] },
      fileSystem: {
        async readDirectory(path: keyof typeof tree) {
          listings.push(path)
          if (!(path in tree)) throw new Error('An unopened directory must not be scanned')
          if (path === 'chapters') await paused
          return tree[path].map((entry) => ({ ...entry, version: 'one' }))
        },
        async readFile(path: string) {
          reads.push(path)
          if (path !== 'chapters/nested/note.txt') throw new Error('An unrelated file was read')
          return { bytes: new TextEncoder().encode('Requested note'), version: 'one' }
        }
      },
      async onSave(workspace: unknown, context: unknown) { saves.push({ workspace, context: { ...(context as object), signal: undefined } }) }
    })
    Object.assign(window, { embedding, listings, reads, saves, hostErrors })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTitle('chapters', { exact: true })).toBeVisible({ timeout: 30_000 })
  expect(await page.evaluate(() => (window as any).listings)).toEqual([''])
  await frame.getByTitle('chapters', { exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).listings)).toEqual(['', 'chapters'])
  expect(await page.evaluate(() => (window as any).reads)).toEqual([])
  await page.evaluate(() => (window as any).releaseDirectory())
  await expect(frame.getByTitle('chapters/part.typ', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as any).reads)).toEqual([])
  expect(await page.evaluate(() => (window as any).saves)).toEqual([])
  const listed = await page.evaluate(() => (window as any).embedding.callTool('tylina_list_files', { directory: 'chapters/nested' }))
  expect(listed.isError, JSON.stringify(listed)).not.toBe(true)
  expect(listed.structuredContent.files).toEqual([{ file: 'chapters/nested/note.txt', kind: 'unloaded' }])
  const read = await page.evaluate(() => (window as any).embedding.callTool('tylina_read_file', { file: 'chapters/nested/note.txt' }))
  expect(read.isError, JSON.stringify(read)).not.toBe(true)
  const removed = await page.evaluate((sha256) => (window as any).embedding.callTool('tylina_delete_files', {
    files: [{ file: 'chapters/nested/note.txt', expectedSha256: sha256 }]
  }), read.structuredContent.sha256)
  expect(removed.isError, JSON.stringify(removed)).not.toBe(true)
  const saves = await page.evaluate(() => (window as any).saves)
  expect(saves.at(-1).context.removals).toEqual({ removedFiles: ['chapters/nested/note.txt'], removedFolders: [] })
  expect(saves.at(-1).workspace).not.toHaveProperty('hostRemovals')
  expect(await page.evaluate(() => (window as any).reads)).toEqual(['chapters/nested/note.txt'])
  expect(await page.evaluate(() => (window as any).listings)).not.toContain('archive')
  expect(await page.evaluate(() => (window as any).hostErrors)).toEqual([])
  await page.screenshot({ path: '.benchmarks/embedding-lazy-directories.png' })
  await page.evaluate(() => (window as any).embedding.dispose())
  expect(errors).toEqual([])
})
