import { expect, test } from '@playwright/test'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'
import { readToolText } from './fixtures/read-tool-result'

test('a rejected browser import is visible and does not block later file operations', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
  })
  await page.goto('/')
  await webMenuAction(page, 'File', 'New')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 120, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('= Import recovery')
  await expect.poll(() => savedMain(page)).toBe('= Import recovery')
  const before = (await savedWorkspace(page))!
  if (!await page.getByTestId('workspace-sidebar').isVisible()) await page.getByRole('button', { name: 'Sidebar', exact: true }).click()
  if (!await page.locator('[data-sidebar-view="files"]').isVisible()) await page.locator('[data-sidebar-view-toggle]').click()
  const drop = (name: string) => page.locator('[data-workspace-root-drop-zone]').evaluate((element, name) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['Imported content'], name, { type: 'text/plain' }))
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, name)
  await drop('main.typ')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Copy', exact: true }).click()
  const failure = page.locator('[data-workspace-entry-error]')
  await expect(failure).toContainText('File operation failed')
  await expect(failure).toContainText('already exists: main.typ')
  await expect(page.locator('#web-notice')).toBeHidden()
  expect(await savedMain(page)).toBe(before.files[before.mainFilePath!].contents)
  await page.screenshot({ path: '../../.benchmarks/web-file-operation-failure.png' })
  await drop('notes.txt')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Copy', exact: true }).click()
  await expect.poll(async () => (await savedWorkspace(page))?.files[`${before.rootPath}/notes.txt`]?.contents).toBe('Imported content')
  await expect(failure).toHaveCount(0)
  await expect(page.locator('.workspaceFileButton').filter({ hasText: 'notes.txt' })).toBeVisible()
})

test('a browser Draft keeps one recent identity through main rename, Undo and reload', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
  })
  await page.goto('/')
  await webMenuAction(page, 'File', 'New')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 120, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('= Browser draft identity')
  await expect.poll(() => savedMain(page)).toBe('= Browser draft identity')
  const before = (await savedWorkspace(page))!
  expect(before.rootPath).toMatch(/^\/drafts\//u)
  if (!await page.getByTestId('workspace-sidebar').isVisible()) await page.getByRole('button', { name: 'Sidebar', exact: true }).click()
  if (!await page.locator('[data-sidebar-view="files"]').isVisible()) await page.locator('[data-sidebar-view-toggle]').click()
  await page.locator('[data-workspace-action="new-folder"]').click()
  await page.locator('[data-workspace-tree-inline-editor] input').fill('empty')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await savedWorkspace(page))?.folders).toContain(`${before.rootPath}/empty`)
  await source.click({ position: { x: 120, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(page.locator('.workspaceFolderItem').filter({ hasText: 'empty' })).toHaveCount(0)
  await expect.poll(async () => (await savedWorkspace(page))?.folders ?? []).not.toContain(`${before.rootPath}/empty`)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(async () => (await savedWorkspace(page))?.folders).toContain(`${before.rootPath}/empty`)
  await page.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename', exact: true }).fill('report.typ')
  await page.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
  await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBe(`${before.rootPath}/report.typ`)
  await source.click({ position: { x: 120, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBe(before.mainFilePath)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBe(`${before.rootPath}/report.typ`)
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  expect((await savedWorkspace(page))?.rootPath).toBe(before.rootPath)
  expect((await savedWorkspace(page))?.folders).toContain(`${before.rootPath}/empty`)
  expect(await savedMain(page)).toBe('= Browser draft identity')
  const recent = await page.evaluate(async rootPath => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tylina-workspaces')
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<any[]>((resolve, reject) => {
        const request = db.transaction('session').objectStore('session').get('current')
        request.onsuccess = () => resolve(request.result.recentEntries.filter((entry: any) => entry.rootPath === rootPath))
        request.onerror = () => reject(request.error)
      })
    } finally { db.close() }
  }, before.rootPath)
  expect(recent).toHaveLength(1)
  expect(recent[0].mainFilePath).toBe(`${before.rootPath}/report.typ`)
})

test('file-tree rename preserves human history and admits only the chosen binary file for Undo', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') console.log('Browser error:', message.text()) })
  await page.route('**/file-tree-history-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/file-tree-history-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const reads: string[] = [], saves: any[] = []
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'File history', mainFile: 'main.typ', files: { 'main.typ': '= Original\n' },
        filePaths: ['main.typ', 'image.png', 'unrelated.bin'], folders: ['chapters'] },
      fileSystem: { async readFile(path: string) {
        reads.push(path)
        if (path === 'unrelated.bin') throw new Error('Unrelated data must never load')
        return path === 'image.png' ? { bytes: new Uint8Array([0, 255, 128, 13, 10]), version: 'original' } : null
      } },
      async onSave(workspace: any, context: any) { saves.push({ workspace, removals: context.removals }) }
    })
    Object.assign(window, { editor, reads, saves })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).editor.callTool('tylina', { command, args }), { command, args })
  const read = async (path: string) => page.evaluate((path) =>
    (window as any).editor.callTool('read', { file_path: path }), path)
  const resourceBytes = (path: string) => page.evaluate(async (path) =>
    Array.from((await (window as any).editor.getWorkspace()).resources[path] ?? []), path)
  await call('view.set', { target: 'workspace', value: true })
  await call('view.set', { target: 'workspaceView', value: 'files' })
  await call('view.set', { target: 'mode', value: 'split' })
  const source = frame.getByTestId('monaco-source-editor')
  await expect(source).toBeVisible()
  await source.click({ position: { x: 150, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type('x')
  await expect.poll(async () => readToolText(await read('main.typ'))).toBe('= Original\nx')
  const rename = async (before: string, after: string) => {
    await frame.locator('.workspaceFileButton').filter({ hasText: before }).click({ button: 'right' })
    await frame.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await frame.getByRole('textbox', { name: 'Rename', exact: true }).fill(after)
    await frame.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
    await expect(frame.locator('.workspaceFileButton').filter({ hasText: after })).toBeVisible()
  }
  const history = async (redo = false) => {
    await source.click({ position: { x: 150, y: 12 } })
    await page.keyboard.press(redo ? 'ControlOrMeta+Shift+Z' : 'ControlOrMeta+Z')
  }
  await rename('main.typ', 'renamed.typ')
  await history()
  await expect.poll(async () => readToolText(await read('main.typ'))).toBe('= Original\nx')
  await history()
  await expect.poll(async () => readToolText(await read('main.typ'))).toBe('= Original')
  await history(true); await history(true)
  await expect.poll(async () => readToolText(await read('renamed.typ'))).toBe('= Original\nx')
  await rename('image.png', 'renamed.png')
  await read('renamed.png')
  const bytes = await resourceBytes('renamed.png')
  await history()
  await read('image.png')
  expect(await resourceBytes('image.png')).toEqual(bytes)
  await history(true)
  await read('renamed.png')
  expect(await resourceBytes('renamed.png')).toEqual(bytes)
  await frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.png' }).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await frame.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.png' })).toHaveCount(0)
  await history()
  await read('renamed.png')
  expect(await resourceBytes('renamed.png')).toEqual(bytes)
  await frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })
    .dragTo(frame.locator('.workspaceFolderItem').filter({ hasText: 'chapters' }))
  await frame.getByRole('alertdialog').getByRole('button', { name: 'Move', exact: true }).click()
  await expect.poll(async () => (await call('editor.state')).structuredContent.mainFile).toBe('chapters/renamed.typ')
  await expect.poll(async () => readToolText(await read('chapters/renamed.typ'))).toBe('= Original\nx')
  await history()
  await expect.poll(async () => (await call('editor.state')).structuredContent.mainFile).toBe('renamed.typ')
  await expect.poll(async () => readToolText(await read('renamed.typ'))).toBe('= Original\nx')
  await history(true)
  await expect.poll(async () => (await call('editor.state')).structuredContent.mainFile).toBe('chapters/renamed.typ')
  await expect.poll(async () => readToolText(await read('chapters/renamed.typ'))).toBe('= Original\nx')
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  expect(await page.evaluate(() => [...new Set((window as any).reads)])).toEqual(['image.png'])
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await expect(frame.locator('.typst-doc').first()).toBeVisible()
  await page.screenshot({ path: '../../.benchmarks/web-file-tree-history.png' })
  expect(errors).toEqual([])
  await page.evaluate(() => (window as any).editor.dispose())
})
for (const mainless of [false, true]) {
test(`directory rename and delete preserve a lazy subtree through Undo and Redo (${mainless ? 'without main' : 'with main'})`, async ({ page }) => {
  test.setTimeout(120_000)
  await page.route('**/directory-history-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/directory-history-host')
  await page.evaluate(async (mainless) => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const bytes = new Map<string, Uint8Array>([
      ['main.typ', new TextEncoder().encode('= Directory history\n')],
      ['chapters/nested/notes.txt', new TextEncoder().encode('Exact notes\r\n中文')],
      ['chapters/nested/image.bin', new Uint8Array([0, 255, 128, 13, 10])],
      ['chapters/empty.bin', new Uint8Array()]
    ])
    let folders = ['chapters', 'chapters/nested', 'chapters/empty', 'unrelated']
    const reads: string[] = [], lists: string[] = [], saves: any[] = []
    const saveState = { fail: false }
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'Directory history', mainFile: mainless ? null : 'main.typ', files: { 'main.typ': '= Directory history\n' },
        filePaths: ['main.typ'], folders: ['chapters', 'unrelated'] },
      fileSystem: {
        async readFile(path: string) {
          reads.push(path)
          if (path.startsWith('unrelated')) throw new Error('Unrelated data must stay lazy')
          const content = bytes.get(path)
          return content ? { bytes: content, version: 'fixture' } : null
        },
        async readDirectory(path: string) {
          lists.push(path)
          if (path.startsWith('unrelated')) throw new Error('Unrelated directories must stay lazy')
          const prefix = path ? `${path}/` : ''
          return [...folders.map(name => ({ name, kind: 'directory' })), ...[...bytes.keys()].map(name => ({ name, kind: 'file' }))]
            .filter(entry => entry.name.startsWith(prefix) && !entry.name.slice(prefix.length).includes('/'))
            .map(entry => ({ ...entry, name: entry.name.slice(prefix.length), version: 'fixture', mode: entry.kind === 'file' ? 0o750 : 0o700 }))
        }
      },
      async onSave(workspace: any, context: any) {
        if (saveState.fail) throw new Error('Directory save unavailable')
        saves.push({ workspace, removals: context.removals })
        for (const path of context.removals.removedFiles) bytes.delete(path)
        for (const [path, text] of Object.entries(workspace.files)) bytes.set(path, new TextEncoder().encode(text as string))
        for (const [path, data] of Object.entries(workspace.resources ?? {})) bytes.set(path, data as Uint8Array)
        folders = [...new Set([...folders.filter(path => !context.removals.removedFolders.includes(path)),
          ...(workspace.folders ?? [])])]
      }
    })
    Object.assign(window, { directoryEditor: editor, directoryReads: reads, directoryLists: lists,
      directorySaves: saves, directorySaveState: saveState })
  }, mainless)
  const frame = page.frameLocator('#editor iframe')
  if (mainless) await expect(frame.getByTestId('workspace-empty-document')).toBeVisible()
  else await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).directoryEditor.callTool('tylina', { command, args }), { command, args })
  await call('view.set', { target: 'workspace', value: true })
  await call('view.set', { target: 'workspaceView', value: 'files' })
  if (mainless) {
    await frame.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click()
    await expect(frame.getByTestId('monaco-source-editor')).toBeVisible()
  }
  await call('view.set', { target: 'mode', value: 'split' })
  const source = frame.getByTestId('monaco-source-editor')
  await expect(source).toBeVisible()
  const saved = () => page.evaluate(() => {
    const latest = (window as any).directorySaves.at(-1)?.workspace
    return latest && { mainFile: latest.mainFile, files: latest.files, folders: latest.folders, entryModes: latest.entryModes,
      resources: Object.fromEntries(Object.entries(latest.resources ?? {}).map(([path, bytes]) => [path, Array.from(bytes as Uint8Array)])) }
  })
  const history = async (redo = false) => {
    await source.click({ position: { x: 140, y: 12 } })
    await page.keyboard.press(redo ? 'ControlOrMeta+Shift+Z' : 'ControlOrMeta+Z')
  }
  const assertTree = async (name: string) => {
    await expect.poll(saved).toMatchObject({ files: { [`${name}/nested/notes.txt`]: 'Exact notes\r\n中文', [`${name}/empty.bin`]: '' },
      resources: { [`${name}/nested/image.bin`]: [0, 255, 128, 13, 10] } })
    expect((await saved()).folders).toContain(`${name}/empty`)
    expect((await saved()).mainFile).toBe(mainless ? null : 'main.typ')
    expect((await saved()).entryModes).toMatchObject({ [name]: 0o700, [`${name}/empty`]: 0o700,
      [`${name}/nested`]: 0o700, [`${name}/nested/notes.txt`]: 0o750,
      [`${name}/nested/image.bin`]: 0o750, [`${name}/empty.bin`]: 0o750 })
  }
  await frame.locator('.workspaceFolderItem').filter({ hasText: 'chapters' }).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await frame.getByRole('textbox', { name: 'Rename', exact: true }).fill('renamed')
  await frame.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
  await assertTree('renamed')
  await expect(source).toBeVisible()
  await history(); await assertTree('chapters')
  await history(true); await assertTree('renamed')
  if (mainless) await page.evaluate(() => { (window as any).directorySaveState.fail = true })
  await frame.locator('.workspaceFolderItem').filter({ hasText: 'renamed' }).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await frame.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  if (mainless) {
    const notice = frame.locator('.workspaceSaveNotice')
    await expect(notice).toContainText('Directory save unavailable')
    expect((await saved()).folders).toContain('renamed')
    await expect.poll(async () => (await page.evaluate(() => (window as any).directoryEditor.getWorkspace())).folders)
      .not.toContain('renamed')
    await expect(source).toBeVisible()
    await page.evaluate(() => { (window as any).directorySaveState.fail = false })
    await notice.getByRole('button', { name: /Retry/ }).click()
    await expect(notice).toBeHidden()
  }
  await expect.poll(async () => (await saved()).folders).not.toContain('renamed')
  await history(); await assertTree('renamed')
  await history(true)
  await expect.poll(async () => (await saved()).folders).not.toContain('renamed')
  expect(await page.evaluate(() => (window as any).directoryReads.some((path: string) => path.startsWith('unrelated')))).toBe(false)
  expect(await page.evaluate(() => (window as any).directoryLists.some((path: string) => path.startsWith('unrelated')))).toBe(false)
  await page.screenshot({ path: `../../.benchmarks/web-directory-history${mainless ? '-mainless' : ''}.png` })
})
}

test('renaming and moving a main-file directory keeps relative includes live through editing and Undo', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/include-history-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/include-history-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const saves: any[] = []
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'Relative includes', mainFile: 'chapters/main.typ',
        files: { 'chapters/main.typ': '#include "part.typ"\n', 'chapters/part.typ': '= Original dependency\n' },
        folders: ['chapters', 'archive'] },
      async onSave(workspace: any) { saves.push(workspace) }
    })
    Object.assign(window, { editor, saves })
  })
  const frame = page.frameLocator('#editor iframe')
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).editor.callTool('tylina', { command, args }), { command, args })
  const read = async (path: string) => readToolText(await page.evaluate((path) =>
    (window as any).editor.callTool('read', { file_path: path }), path))
  const ready = async (main: string) => {
    await expect.poll(async () => (await call('editor.state')).structuredContent.mainFile).toBe(main)
    expect((await call('document.validate')).structuredContent.valid).toBe(true)
    await expect(frame.locator('.typst-doc').first()).toBeVisible()
  }
  await ready('chapters/main.typ')
  await call('view.set', { target: 'workspace', value: true })
  await call('view.set', { target: 'workspaceView', value: 'files' })
  await call('view.set', { target: 'mode', value: 'split' })
  await frame.locator('.workspaceFolderItem').filter({ hasText: 'chapters' }).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const name = frame.getByRole('textbox', { name: 'Rename', exact: true })
  await name.fill('renamed'); await name.press('Enter')
  await ready('renamed/main.typ')
  expect(await read('renamed/main.typ')).toBe('#include "part.typ"')
  await frame.locator('.workspaceFolderItem').filter({ hasText: 'renamed' })
    .dragTo(frame.locator('.workspaceFolderItem').filter({ hasText: 'archive' }))
  await frame.getByRole('alertdialog').getByRole('button', { name: 'Move', exact: true }).click()
  await ready('archive/renamed/main.typ')
  const part = frame.locator('.workspaceFileButton').filter({ hasText: 'part.typ' })
  if (!await part.isVisible()) await frame.locator('.workspaceFolderItem').filter({ hasText: 'renamed' }).click()
  await part.click()
  const source = frame.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 140, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await source.evaluate(() => {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', '= Updated dependency\n#pagebreak()\nSecond page.\n')
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', {
      clipboardData: transfer, bubbles: true, cancelable: true
    }))
  })
  await expect.poll(() => read('archive/renamed/part.typ')).toBe('= Updated dependency\n#pagebreak()\nSecond page.')
  await ready('archive/renamed/main.typ')
  expect((await call('render.summary')).structuredContent.pageCount).toBe(2)
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  const saved = await page.evaluate(() => (window as any).saves.at(-1))
  expect(saved.mainFile).toBe('archive/renamed/main.typ')
  expect(saved.files).toEqual({ 'archive/renamed/main.typ': '#include "part.typ"\n', 'archive/renamed/part.typ': '= Updated dependency\n#pagebreak()\nSecond page.\n' })
  await source.click({ position: { x: 140, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => read('archive/renamed/part.typ')).toBe('= Original dependency')
  await page.keyboard.press('ControlOrMeta+Z')
  await ready('renamed/main.typ')
  await page.keyboard.press('ControlOrMeta+Z')
  await ready('chapters/main.typ')
  expect((await call('render.summary')).structuredContent.pageCount).toBe(1)
  expect(await read('chapters/part.typ')).toBe('= Original dependency')
  await page.screenshot({ path: '../../.benchmarks/web-relative-include-rename.png' })
  expect(errors).toEqual([])
  await page.evaluate(() => (window as any).editor.dispose())
})

test('file rename and cross-directory move rewrite includes in the same Undo transactions', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/include-invalidation-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/include-invalidation-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'Include references', mainFile: 'main.typ', folders: ['archive'],
        files: { 'main.typ': '#include "part.typ"\n', 'part.typ': '= Original dependency\n' } },
      async onSave(workspace: any) { (window as any).saved = workspace }
    })
    Object.assign(window, { editor })
  })
  const frame = page.frameLocator('#editor iframe')
  const call = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).editor.callTool('tylina', { command, args }), { command, args })
  const validate = async () => (await call('document.validate')).structuredContent.valid
  expect(await validate()).toBe(true)
  await expect(frame.locator('.typst-doc').first()).toBeVisible()
  await call('view.set', { target: 'workspace', value: true })
  await call('view.set', { target: 'workspaceView', value: 'files' })
  await call('view.set', { target: 'mode', value: 'split' })
  await frame.locator('.workspaceFileButton').filter({ hasText: 'part.typ' }).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const name = frame.getByRole('textbox', { name: 'Rename', exact: true })
  await name.fill('renamed.typ'); await name.press('Enter')
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })).toBeVisible()
  expect(await validate()).toBe(true)
  await expect(frame.locator('.typst-doc').first()).toBeVisible()
  const readMain = async () => readToolText(await page.evaluate(() =>
    (window as any).editor.callTool('read', { file_path: 'main.typ' })))
  expect(await readMain()).toBe('#include "renamed.typ"')
  expect((await call('render.summary')).structuredContent.pageCount).toBe(1)
  await frame.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click()
  await frame.getByTestId('monaco-source-editor').click({ position: { x: 140, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(readMain).toBe('#include "part.typ"')
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'part.typ' })).toBeVisible()
  expect(await validate()).toBe(true)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(readMain).toBe('#include "renamed.typ"')
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })).toBeVisible()
  expect(await validate()).toBe(true)
  expect((await call('render.summary')).structuredContent.pageCount).toBe(1)
  await frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })
    .dragTo(frame.locator('.workspaceFolderItem').filter({ hasText: 'archive' }))
  await frame.getByRole('alertdialog').getByRole('button', { name: 'Move', exact: true }).click()
  await expect.poll(readMain).toBe('#include "archive/renamed.typ"')
  expect(await validate()).toBe(true)
  expect((await call('workspace.save')).structuredContent.saved).toBe(true)
  expect(await page.evaluate(() => (window as any).saved.files)).toEqual({
    'main.typ': '#include "archive/renamed.typ"\n', 'archive/renamed.typ': '= Original dependency\n'
  })
  await frame.getByTestId('monaco-source-editor').click({ position: { x: 140, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(readMain).toBe('#include "renamed.typ"')
  expect(await validate()).toBe(true)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(readMain).toBe('#include "archive/renamed.typ"')
  expect(await validate()).toBe(true)
  await page.screenshot({ path: '../../.benchmarks/web-include-invalidation-recovered.png' })
  expect(errors).toEqual([])
  await page.evaluate(() => (window as any).editor.dispose())
})
