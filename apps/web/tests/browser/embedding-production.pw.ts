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

test('an explicit proposal commit preserves a newer owner revision and the human draft', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Checks the static distribution')
  const directory = await mkdtemp(join(tmpdir(), 'tylina-editor-commit-'))
  const file = join(directory, 'main.typ')
  const initial = 'Human observation.\r\n\r\n$ d = v t $\r\n'
  const concurrent = initial + '\r\nA separate owner edit.\r\n'
  const read = () => readFile(file, 'utf8')
  let revision = 0
  let commits = 0
  let ownerQueue = Promise.resolve()
  // Only this owner writes the fixture. The version condition and write are
  // serialized here; this is not a guarantee about unrelated filesystem writers.
  const commit = (source: string, expected: number) => {
    const result = ownerQueue.then(async () => {
      if (expected !== revision) return null
      await writeFile(file, source, 'utf8')
      commits++
      return ++revision
    })
    ownerQueue = result.then(() => {}, () => {})
    return result
  }

  try {
    await writeFile(file, initial, 'utf8')
    await page.route('**/proposal-host', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><div id="editor" style="height:100vh"></div>'
    }))
    await page.route('**/proposal-commit', async route => {
      const { source, expected } = route.request().postDataJSON() as { source: string; expected: number }
      const next = await commit(source, expected)
      await route.fulfill(next === null ? { status: 409 } : { json: { revision: next } })
    })
    await page.goto('/proposal-host')
    const editor = page.frameLocator('#editor iframe')
    await page.evaluate(async initial => {
      const url = '/tylina-embed.js'
      const { createTylinaEditor } = await import(/* @vite-ignore */ url) as typeof import('../../../../packages/embed/src')
      let draftRevision = 0
      const embedding = await createTylinaEditor(document.getElementById('editor')!, {
        editorUrl: '/embed.html', locale: 'en', workspaceRevision: 'draft-0',
        workspace: { name: 'Proposal fixture', mainFile: 'main.typ', files: { 'main.typ': initial } },
        async onSave(_workspace, { revision }) {
          if (revision !== `draft-${draftRevision}`) throw new Error('Draft changed')
          return { revision: `draft-${++draftRevision}` }
        }
      })
      const source = async () => (await embedding.getWorkspace()).files['main.typ']
      const preview = async (expected: number, suffix: string) => {
        const base = await source()
        return { base, source: base + suffix, expected }
      }
      const apply = async (proposed: Awaited<ReturnType<typeof preview>>) => {
        embedding.element.inert = true
        try {
          if (!await embedding.save()) throw new Error('Draft could not settle')
          const workspace = await embedding.getWorkspace()
          if (workspace.files['main.typ'] !== proposed.base) return 'draft conflict'
          const response = await fetch('/proposal-commit', { method: 'POST', body: JSON.stringify(proposed) })
          if (response.status === 409) return 'owner conflict'
          if (!response.ok) throw new Error('Owner commit failed')
          const receipt = await response.json() as { revision: number }
          if (receipt.revision !== proposed.expected + 1) throw new Error('Owner returned an unexpected revision')
          const old = draftRevision
          await embedding.refreshWorkspace({ ...workspace, files: { ...workspace.files, 'main.typ': proposed.source } }, {
            expectedRevision: `draft-${old}`, revision: `draft-${old + 1}`
          })
          draftRevision++
          return 'applied'
        } finally { embedding.element.inert = false }
      }
      Object.assign(window, { testProposal: { source, preview, apply } })
      await embedding.setMode('split')
    }, initial)
    const source = () => page.evaluate(() => (window as any).testProposal.source()) as Promise<string>
    const preview = (expected: number, suffix: string) => page.evaluate(({ expected, suffix }) =>
      (window as any).testProposal.preview(expected, suffix), { expected, suffix }) as Promise<{ base: string; source: string; expected: number }>
    const apply = (proposal: Awaited<ReturnType<typeof preview>>) =>
      page.evaluate(proposal => (window as any).testProposal.apply(proposal), proposal)
    await expect(editor.locator('.typst-doc')).toBeVisible()
    await editor.getByTestId('monaco-source-editor').click({ position: { x: 110, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
    await page.keyboard.insertText('Hand-edited draft. ')
    await expect.poll(source).toContain('Hand-edited draft.')
    const draft = await source()
    expect(draft).toBe('Hand-edited draft. ' + initial)
    const stale = await preview(0, '\r\n\r\nAgent proposal.\r\n')
    expect(stale.base).toBe(draft)
    expect(await read()).toBe(initial)
    expect(commits).toBe(0)
    expect(await commit(concurrent, 0)).toBe(1)
    expect(await apply(stale)).toBe('owner conflict')
    expect(await read()).toBe(concurrent)
    expect(await source()).toBe(draft)
    expect(commits).toBe(1)

    // The user reviews a new proposal that preserves the separate owner edit.
    const fresh = await preview(1, '\r\n\r\nA separate owner edit.\r\n\r\nReviewed agent revision.\r\n')
    expect(await read()).toBe(concurrent)
    expect(await apply(fresh)).toBe('applied')
    expect(await read()).toBe(fresh.source)
    expect(commits).toBe(2)
    await expect.poll(source).toBe(fresh.source)
    await expect(editor.locator('.typst-text').filter({ hasText: 'Reviewed agent revision.' })).toBeVisible()
    await expect(editor.getByTestId('monaco-source-editor')).toContainText('Reviewed agent revision.')
    expect(await read()).toContain('$ d = v t $\r\n')
    const history = async (label: string) => {
      await editor.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Edit', exact: true }).click()
      await editor.getByRole('menuitem', { name: label, exact: true }).click()
    }
    await history('Undo')
    await expect.poll(source).toBe(draft)
    expect(await read()).toBe(fresh.source)
    await history('Redo')
    await expect.poll(source).toBe(fresh.source)
    expect(await read()).toBe(fresh.source)
    expect(commits).toBe(2)
  } finally {
    await page.close()
    await ownerQueue
    await rm(directory, { recursive: true, force: true })
  }
})
