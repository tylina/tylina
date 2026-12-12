import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyEmbeddedLineEndings } from './fixtures/embedded-line-endings'

test('a plain host page loads the distributed SDK and production editor assets', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Checks the static distribution')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/embedding-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/embedding-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', theme: 'light', locale: 'en', tools: true,
      workspace: { name: 'Production embedding', mainFile: 'main.typ', files: { 'main.typ': 'Production source.' } },
      async onSave(workspace: { files: Record<string, string> }) {
        sessionStorage.setItem('host-source', workspace.files['main.typ'])
      }
    })
    Object.assign(window, { embedding })
    await embedding.setMode('split')
  })
  const editor = page.frameLocator('#editor iframe')
  await expect(editor.locator('.typst-doc')).toBeVisible()
  await editor.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nSaved by the host. 中文。')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toContain('Saved by the host. 中文。')
  await expect(editor.locator('#web-toolbar [role="status"]')).toHaveCount(0)
  await verifyEmbeddedLineEndings(page, editor, 'embedding', 'Production source.\n\nSaved by the host. 中文。')
  await page.evaluate(async () => {
    const embedding = (window as unknown as { embedding: { save(): Promise<boolean>; dispose(): void } }).embedding
    if (!await embedding.save()) throw new Error('Host save failed')
    embedding.dispose()
  })
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('rapid Source navigation in an embedded document does not exhaust React updates', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Checks the static distribution')
  const source = '#let title = "Tylina in dsh"\r\n= #title\r\n\r\nHello 世界\r\n updated Agent tool\r\n\r\nExternal Harness edit\r\nAgent loop verified.\r\nContinued after compaction.'
  const selected = 'Continued after compaction.'
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.route('**/embedding-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/embedding-host')
  await page.evaluate(async (source) => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', locale: 'en', tools: true,
      workspace: { name: 'Source navigation', mainFile: 'main.typ', files: { 'main.typ': source } }
    })
    Object.assign(window, { embedding })
    await embedding.setMode('split')
  }, source)
  const editor = page.frameLocator('#editor iframe')
  await expect(editor.locator('.typst-doc')).toBeVisible()
  await editor.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  for (const _ of source.slice(0, source.indexOf(selected)).replaceAll('\r\n', '\n')) await page.keyboard.press('ArrowRight')
  for (const _ of selected) await page.keyboard.press('Shift+ArrowRight')
  const selection = await page.evaluate(async () => {
    const embedding = (window as unknown as { embedding: import('../../../../packages/embed/src').TylinaEditor }).embedding
    return (await embedding.callTool('tylina', { command: 'editor.state' })).structuredContent
  })
  expect(selection).toMatchObject({ selection: { text: selected } })
  expect(errors).toEqual([])
})

test('visual edits and undo survive reopening a host-owned Typst file', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Checks the static distribution')
  const directory = await mkdtemp(join(tmpdir(), 'tylina-editor-roundtrip-'))
  const file = join(directory, 'main.typ')
  const initial = 'Original paragraph.\n\n$ d = v t $\n'
  const read = () => readFile(file, 'utf8')
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  try {
    await writeFile(file, initial, 'utf8')
    await page.route('**/roundtrip-host', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><div id="editor" style="height:100vh"></div>'
    }))
    // This host owns a single disposable file. No route accepts a path or touches a real workspace.
    await page.route('**/roundtrip-document', async route => {
      const request = route.request()
      if (request.method() === 'GET') {
        await route.fulfill({ contentType: 'text/plain; charset=utf-8', body: await read() })
      } else if (request.method() === 'PUT') {
        await writeFile(file, request.postData() ?? '', 'utf8')
        await route.fulfill({ status: 204 })
      } else {
        await route.fulfill({ status: 405 })
      }
    })
    const open = async () => {
      await page.goto('/roundtrip-host')
      await page.evaluate(async () => {
        const url = '/tylina-embed.js'
        const { createTylinaEditor } = await import(/* @vite-ignore */ url) as typeof import('../../../../packages/embed/src')
        const documentResponse = await fetch('/roundtrip-document')
        if (!documentResponse.ok) throw new Error('Cannot reopen fixture')
        const embedding = await createTylinaEditor(document.getElementById('editor')!, {
          editorUrl: '/embed.html', locale: 'en', tools: true,
          workspace: { name: 'Host document', mainFile: 'main.typ', files: { 'main.typ': await documentResponse.text() } },
          async onSave(workspace) {
            const saved = await fetch('/roundtrip-document', { method: 'PUT', body: workspace.files['main.typ'] })
            if (!saved.ok) throw new Error('Cannot save fixture')
          }
        })
        Object.assign(window, { embedding })
      })
    }
    const editor = page.frameLocator('#editor iframe')
    await open()
    const paragraph = editor.locator('.typst-text').first()
    await paragraph.scrollIntoViewIfNeeded()
    const bounds = (await paragraph.boundingBox())!
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await editor.getByTestId('document-input-bridge').focus()
    await page.keyboard.insertText(' visual edit ')
    await expect.poll(read).toContain('visual edit')
    const edited = await read()
    expect(edited).toContain('$ d = v t $')
    const history = async (label: string) => {
      await editor.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Edit', exact: true }).click()
      await editor.getByRole('menuitem', { name: label, exact: true }).click()
    }
    await history('Undo')
    await expect.poll(read).toBe(initial)
    await history('Redo')
    await expect.poll(read).toBe(edited)
    await open()
    await expect(editor.locator('.typst-doc')).toBeVisible()
    const reopened = await page.evaluate(async () => {
      const { embedding } = window as unknown as { embedding: import('../../../../packages/embed/src').TylinaEditor }
      await embedding.setMode('split')
      return (await embedding.getWorkspace()).files['main.typ']
    })
    expect(reopened).toBe(edited)
    await expect(editor.getByTestId('monaco-source-editor')).toContainText('visual edit')
    expect(pageErrors).toEqual([])
  } finally {
    await page.close()
    await rm(directory, { recursive: true, force: true })
  }
})
