import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyFileTreeImport } from './file-tree-import-check.mjs'
import { createDirectoryHistoryFixture, verifyDirectoryHistory } from './directory-history-check.mjs'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-file-tree-history-')))
const draftMode = process.env.TYLINA_FILE_TREE_DRAFT === '1'
const project = draftMode ? join(directory, 'profile/v1/drafts/file-tree') : join(directory, 'project')
const workspaceIdentity = draftMode ? '/drafts/file-tree' : project
const main = join(project, 'main.typ'), renamed = join(project, 'renamed.typ')
await mkdir(project, { recursive: true }); await writeFile(main, '= Original\n')
// Never open this source in Monaco: rename must admit compiler-discovered edits itself.
const reference = join(project, 'reference.typ')
const referenceSource = name => `// Preserve this unopened document.\n#include "${name}"\n`
await writeFile(reference, referenceSource('main.typ'))
await createDirectoryHistoryFixture(project)
const image = join(project, 'image.png'), renamedImage = join(project, 'renamed.png'), imageBytes = Buffer.from([0, 255, 128, 13, 10])
await writeFile(image, imageBytes)
if (draftMode) {
  const mainFilePath = `${workspaceIdentity}/main.typ`
  const entry = { kind: 'untitled', rootPath: workspaceIdentity, mainFilePath, label: 'Draft files', updatedAt: 1 }
  await writeFile(join(project, 'metadata.json'), JSON.stringify({ version: 1, ...entry, activeSourceFilePath: mainFilePath, title: null }))
  await writeFile(join(directory, 'profile/v1/recent.json'), JSON.stringify({ version: 2, updatedAt: 1, recentEntries: [entry], workspaces: [] }))
  await writeFile(join(directory, 'profile/v1/settings.json'), JSON.stringify({ version: 2, updatedAt: 1, sidebarCollapsed: false,
    currentWorkspaceRootPath: workspaceIdentity, activeSourceFilePath: mainFilePath, mode: 'split',
    currentWorkspace: { workspaceRootPath: workspaceIdentity, activeSourceFilePath: mainFilePath, entry } }))
}
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'profile'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let app
const control = (request) => app.evaluate(async ({ BrowserWindow, ipcMain }, { request, project }) => {
  const window = BrowserWindow.getAllWindows()[0], requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ipcMain.removeListener('tylina:mcp-control:response', receive); reject(new Error('Control timed out')) }, 30_000)
    const receive = (event, result) => {
      if (event.sender !== window.webContents || result.requestId !== requestId) return
      clearTimeout(timer); ipcMain.removeListener('tylina:mcp-control:response', receive)
      if (!result.ok) reject(new Error(result.error)); else resolve(result.result)
    }
    ipcMain.on('tylina:mcp-control:response', receive)
    window.webContents.send('tylina:mcp-control:request', { ...request, requestId, workspaceIdentityPath: project })
  })
}, { request, project: workspaceIdentity })
const history = redo => app.evaluate(({ Menu }, redo) => {
  const visit = menu => { for (const item of menu.items) {
    if (item.label === (redo ? 'Redo' : 'Undo')) { item.click(); return true }
    if (item.submenu && visit(item.submenu)) return true
  } }
  assertMenu(visit(Menu.getApplicationMenu()))
  function assertMenu(found) { if (!found) throw new Error('History menu unavailable') }
}, redo)
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop')], env, timeout: 60_000 })
  const page = await app.firstWindow(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => {
    const trace = []; window.fileTreeDragTrace = trace
    for (const type of ['dragstart', 'dragenter', 'dragover', 'drop', 'dragend']) {
      document.addEventListener(type, event => {
        trace.push({ type, at: performance.now(), target: event.target?.className,
          x: event.clientX, y: event.clientY, types: [...event.dataTransfer.types] })
        if (trace.length > 128) trace.shift()
      }, true)
    }
  })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  if (!draftMode) {
    await app.evaluate(({ dialog, BrowserWindow }, project) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
      BrowserWindow.getAllWindows()[0].webContents.send('tylina:application-menu:open-workspace-item', 'workspace')
    }, project)
  }
  await expect.poll(async () => {
    try { return (await control({ kind: 'get-current-main-file' })).mainFile } catch { return undefined }
  }, { timeout: 20_000 }).toBe(draftMode ? 'main.typ' : null)
  if (!draftMode) await control({ kind: 'set-main-file', mainFileRelativePath: 'main.typ' })
  await control({ kind: 'set-view', change: { target: 'workspace', value: true } })
  await control({ kind: 'set-view', change: { target: 'workspaceView', value: 'files' } })
  const source = page.getByTestId('monaco-source-editor')
  if (!await source.isVisible()) {
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('tylina.display.split-view').click())
  }
  await expect(source).toContainText('Original')
  await source.click({ position: { x: 150, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End'); await page.keyboard.type('x')
  await expect.poll(() => readFile(main, 'utf8')).toBe('= Original\nx')
  await page.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename', exact: true }).fill('renamed.typ')
  await page.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
  await expect.poll(() => readFile(renamed, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect.poll(() => readFile(reference, 'utf8')).toBe(referenceSource('renamed.typ'))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await history(false)
  await expect.poll(() => readFile(main, 'utf8').catch(() => null), { timeout: 15_000 }).toBe('= Original\nx')
  await expect.poll(() => readFile(reference, 'utf8')).toBe(referenceSource('main.typ'))
  await expect.poll(() => readFile(renamed).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, 'main.typ')
  await history(false)
  await expect.poll(() => readFile(main, 'utf8')).toBe('= Original\n')
  await history(true); await history(true)
  await expect.poll(() => readFile(renamed, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect.poll(() => readFile(reference, 'utf8')).toBe(referenceSource('renamed.typ'))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await page.locator('.workspaceFileButton').filter({ hasText: 'image.png' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename', exact: true }).fill('renamed.png')
  await page.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
  await expect.poll(() => readFile(renamedImage).catch(() => null)).toEqual(imageBytes)
  await history(false)
  await expect.poll(() => readFile(image).catch(() => null)).toEqual(imageBytes)
  await expect.poll(() => readFile(renamedImage).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(true)
  await expect.poll(() => readFile(renamedImage).catch(() => null)).toEqual(imageBytes)
  await page.locator('.workspaceFileButton').filter({ hasText: 'renamed.png' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(() => readFile(renamedImage).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(false)
  await expect.poll(() => readFile(renamedImage).catch(() => null)).toEqual(imageBytes)
  await history(true)
  await expect.poll(() => readFile(renamedImage).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  const movedMain = join(project, 'chapters', 'renamed.typ')
  await page.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })
    .dragTo(page.locator('.workspaceFolderItem').filter({ hasText: 'chapters' }))
  await page.getByRole('alertdialog').getByRole('button', { name: 'Move', exact: true }).click()
  await expect.poll(() => readFile(movedMain, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect.poll(() => readFile(reference, 'utf8')).toBe(referenceSource('chapters/renamed.typ'))
  await history(false)
  await expect.poll(() => readFile(renamed, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect.poll(() => readFile(reference, 'utf8')).toBe(referenceSource('renamed.typ'))
  await expect.poll(() => readFile(movedMain).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(true)
  await expect.poll(() => readFile(movedMain, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect.poll(() => readFile(reference, 'utf8')).toBe(referenceSource('chapters/renamed.typ'))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await verifyFileTreeImport({ page, project, temporary: directory, history, expect })
  await verifyDirectoryHistory({ page, project, history, expect, persist: async () => {
    assert.equal((await control({ kind: 'file-command', tool: 'tylina_save_workspace', args: {} })).data.saved, true)
  } })
  {
    await page.locator('[data-workspace-action="new-folder"]').click()
    await page.locator('[data-workspace-tree-inline-editor] input').fill('empty')
    await page.keyboard.press('Enter')
    await expect(page.locator('.workspaceFolderItem').filter({ hasText: 'empty' })).toBeVisible()
    await expect.poll(() => stat(join(project, 'empty')).then(info => info.isDirectory(), () => false)).toBe(true)
    await history(false)
    await expect(page.locator('.workspaceFolderItem').filter({ hasText: 'empty' })).toHaveCount(0)
    await expect.poll(() => stat(join(project, 'empty')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
    await history(true)
    await expect(page.locator('.workspaceFolderItem').filter({ hasText: 'empty' })).toBeVisible()
    await expect.poll(() => stat(join(project, 'empty')).then(info => info.isDirectory(), () => false)).toBe(true)
  }
  if (draftMode) {
    await app.close(); app = undefined
    app = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop')], env, timeout: 60_000 })
    const reopened = await app.firstWindow()
    reopened.on('pageerror', error => errors.push(error.message))
    await expect(reopened.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
    const restored = await reopened.evaluate(() => window.tylina.workspacePersistence.loadSession())
    assert.equal((await stat(join(project, 'chapters/collection'))).mode & 0o777, 0o770)
    assert.equal((await stat(join(project, 'chapters/collection/nested'))).mode & 0o777, 0o750)
    assert.equal((await stat(join(project, 'chapters/collection/empty'))).mode & 0o777, 0o700)
    assert.equal(restored.recentEntries.filter(entry => entry.rootPath === workspaceIdentity).length, 1)
    assert.equal(restored.recentEntries.find(entry => entry.rootPath === workspaceIdentity).label, 'Draft files')
    await control({ kind: 'set-view', change: { target: 'workspaceView', value: 'files' } })
    await expect(reopened.locator('.workspaceFolderItem').filter({ hasText: 'empty' })).toBeVisible()
    assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, 'chapters/renamed.typ')
    if (await reopened.getByRole('button', { name: 'Got it', exact: true }).isVisible()) {
      await reopened.getByRole('button', { name: 'Got it', exact: true }).click()
    }
    await expect(reopened.locator('.typst-doc').first()).toBeVisible()
  }
  await (await app.firstWindow()).screenshot({ path: join(root, `.benchmarks/electron-${draftMode ? 'draft-' : ''}file-tree-history.png`) })
  assert.deepEqual(errors, [])
  console.log('PASS: real file-tree main rename, binary rename/deletion, external imports, atomic Undo/Redo, earlier human history and exact disk bytes')
} catch (error) {
  if (app) console.error('File-tree drag trace:', await (await app.firstWindow()).evaluate(() => window.fileTreeDragTrace).catch(() => []))
  if (app) await (await app.firstWindow()).screenshot({ path: join(root, '.benchmarks/electron-file-tree-history-failure.png'), timeout: 3000 }).catch(() => {})
  app?.process().kill('SIGKILL')
  app = undefined
  throw error
} finally { await app?.close(); await rm(directory, { recursive: true, force: true }) }
