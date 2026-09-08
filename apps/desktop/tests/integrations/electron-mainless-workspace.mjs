import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDirectoryHistoryFixture, verifyDirectoryHistory } from './directory-history-check.mjs'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-mainless-ui-')))
const draftMode = process.env.TYLINA_MAINLESS_DRAFT === '1'
const project = draftMode ? join(directory, 'app-data/v1/drafts/mainless') : join(directory, 'project')
const workspaceIdentity = draftMode ? '/drafts/mainless' : project
const main = join(project, 'main.typ'), notes = join(project, 'notes.txt')
await mkdir(project, { recursive: true })
await writeFile(notes, 'Original notes')
await createDirectoryHistoryFixture(project)
if (draftMode) {
  const entry = { kind: 'untitled', rootPath: workspaceIdentity, mainFilePath: null, label: 'Mainless Draft', updatedAt: 1 }
  await writeFile(join(project, 'metadata.json'), JSON.stringify({ version: 1, ...entry, activeSourceFilePath: null, title: null }))
  await writeFile(join(directory, 'app-data/v1/recent.json'), JSON.stringify({ version: 2, updatedAt: 1, recentEntries: [entry], workspaces: [] }))
  await writeFile(join(directory, 'app-data/v1/settings.json'), JSON.stringify({ version: 2, updatedAt: 1,
    sidebarCollapsed: false, currentWorkspaceRootPath: workspaceIdentity, activeSourceFilePath: null, mode: 'split',
    currentWorkspace: { workspaceRootPath: workspaceIdentity, activeSourceFilePath: null, entry } }))
}
const packagedExecutable = process.env.TYLINA_PACKAGED_EXECUTABLE
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data') }
if (packagedExecutable) delete env.TYLINA_TINYMIST_SIDECAR
else env.TYLINA_TINYMIST_SIDECAR = join(root, 'target/release/tylina-tinymist')
delete env.ELECTRON_RUN_AS_NODE
let application
const launch = () => _electron.launch({ executablePath: packagedExecutable ?? require('electron'),
  args: packagedExecutable ? [] : [join(root, 'apps/desktop')], env, timeout: 60_000 })
const control = (request) => application.evaluate(async ({ BrowserWindow, ipcMain }, { request, project }) => {
  const window = BrowserWindow.getAllWindows()[0], requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { ipcMain.removeListener('tylina:mcp-control:response', receive); reject(new Error('Control timed out')) }, 30_000)
    const receive = (event, response) => {
      if (event.sender !== window.webContents || response.requestId !== requestId) return
      clearTimeout(timeout); ipcMain.removeListener('tylina:mcp-control:response', receive)
      if (!response.ok) reject(new Error(response.error)); else resolve(response.result)
    }
    ipcMain.on('tylina:mcp-control:response', receive)
    window.webContents.send('tylina:mcp-control:request', { ...request, requestId, workspaceIdentityPath: project })
  })
}, { request, project: workspaceIdentity })
const command = async (tool, args) => (await control({ kind: 'file-command', tool, args })).data
const exists = async (file) => { try { await stat(file); return true } catch { return false } }
const checkDraftIdentity = async page => {
  if (!draftMode) return
  const session = await page.evaluate(() => window.tylina.workspacePersistence.loadSession())
  const entries = session.recentEntries.filter(entry => entry.rootPath === '/drafts/mainless')
  assert.equal(entries.length, 1)
  assert.equal(entries[0].kind, 'untitled')
  assert.equal(entries[0].label, 'Mainless Draft')
}
try {
  application = await launch()
  let page = await application.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') console.error(message.text()) })
  await page.evaluate(() => {
    window.compileObservations = []
    window.__tylinaEditorCompileRequestObserver = (event) => window.compileObservations.push(event)
  })
  await expect(page.getByTestId('tylina-root')).toBeVisible({ timeout: 30_000 })
  if (!draftMode) await application.evaluate(({ dialog, BrowserWindow }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
    BrowserWindow.getAllWindows()[0].webContents.send('tylina:application-menu:open-workspace-item', 'workspace')
  }, project)
  await expect.poll(async () => { try { return (await control({ kind: 'get-current-main-file' })).mainFile } catch (error) { return error.message } }, { timeout: 20_000 }).toBe(null)
  const context = (await control({ kind: 'get-editor-context' })).context
  assert.equal(context.mainFile, null); assert.equal(context.selection, null)
  await control({ kind: 'set-view', change: { target: 'workspace', value: true } })
  await control({ kind: 'set-view', change: { target: 'workspaceView', value: 'files' } })
  await page.locator('.workspaceFileButton').filter({ hasText: 'notes.txt' }).click()
  const source = page.getByTestId('monaco-source-editor')
  await expect(source).toBeVisible()
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText(' Human')
  await expect.poll(() => readFile(notes, 'utf8')).toBe('Original notes Human')
  await page.keyboard.press('ControlOrMeta+A')
  assert.equal((await control({ kind: 'get-editor-context' })).context.selection.text, 'Original notes Human')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(notes, 'utf8')).toBe('Original notes')
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, null)
  await verifyDirectoryHistory({ page, project, expect,
    persist: async () => { assert.equal((await command('tylina_save_workspace', {})).saved, true) },
    history: async redo => {
    await source.click({ position: { x: 100, y: 12 } })
    await page.keyboard.press(redo ? 'ControlOrMeta+Shift+Z' : 'ControlOrMeta+Z')
  } })
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, null)
  await command('tylina_save_workspace', {})
  await checkDraftIdentity(page)
  await application.close()
  application = await launch(); page = await application.firstWindow()
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('monaco-source-editor')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('Original notes')
  assert.equal((await stat(join(project, 'chapters/collection'))).mode & 0o777, 0o770)
  assert.equal(await readFile(join(project, 'chapters/collection/nested/notes.txt'), 'utf8'), 'Exact notes\r\n中文')
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, null)
  const read = await command('tylina_read_file', { file: 'notes.txt' })
  assert.equal(read.text, 'Original notes')
  assert.equal((await command('tylina_edit_file', { file: 'notes.txt', expectedSha256: read.sha256,
    edits: [{ start: 0, end: 8, text: 'Edited' }] })).saved, true)
  assert.equal(await readFile(notes, 'utf8'), 'Edited notes')
  await command('tylina_write_file', { file: 'main.typ', contents: 'A real document.', expectedSha256: null })
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, null)
  await page.screenshot({ path: join(directory, 'before-main.png') })
  await control({ kind: 'set-main-file', mainFileRelativePath: 'main.typ' })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  const mainRead = await command('tylina_read_file', { file: 'main.typ' })
  await command('tylina_delete_files', { files: [{ file: 'main.typ', expectedSha256: mainRead.sha256 }] })
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, null)
  await expect.poll(() => exists(main)).toBe(false)
  await page.locator('body').click({ position: { x: 300, y: 240 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => exists(main), { timeout: 15_000 }).toBe(true)
  assert.equal(await readFile(main, 'utf8'), 'A real document.')
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, 'main.typ')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => exists(main), { timeout: 15_000 }).toBe(false)
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, null)
  assert.equal((await command('tylina_save_workspace', {})).saved, true)
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(directory, 'after-redo.png') })
  await application.close()
  application = await launch(); page = await application.firstWindow()
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => { try { return (await control({ kind: 'get-current-main-file' })).mainFile } catch (error) { return error.message } }, { timeout: 20_000 }).toBe(null)
  assert.equal((await command('tylina_read_file', { file: 'notes.txt' })).text, 'Edited notes')
  assert.equal(await exists(main), false)
  await checkDraftIdentity(page)
  assert.deepEqual(errors, [])
  console.log(`PASS: mainless ${draftMode ? 'Draft' : 'workspace'} Agent editing, directory rename/move/delete, permissions, main selection, Undo/Redo and restart; ${directory}`)
} catch (error) {
  if (application) console.error('Compile observations', await (await application.firstWindow()).evaluate(() => window.compileObservations))
  if (application) await (await application.firstWindow()).screenshot({ path: join(directory, 'failure.png') }).catch(() => undefined)
  console.error(`Evidence: ${directory}`)
  throw error
} finally { await application?.close() }
