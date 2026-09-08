import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-mainless-ui-')))
const project = join(directory, 'project'), main = join(project, 'main.typ'), notes = join(project, 'notes.txt')
await mkdir(project)
await writeFile(notes, 'Original notes')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
const launch = () => _electron.launch({ executablePath: require('electron'),
  args: [join(root, 'apps/desktop')], env, timeout: 60_000 })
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
}, { request, project })
const command = async (tool, args) => (await control({ kind: 'file-command', tool, args })).data
const exists = async (file) => { try { await stat(file); return true } catch { return false } }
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
  await application.evaluate(({ dialog, BrowserWindow }, project) => {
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
  await command('tylina_save_workspace', {})
  await application.close()
  application = await launch(); page = await application.firstWindow()
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('monaco-source-editor')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('Original notes')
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
  assert.deepEqual(errors, [])
  console.log(`PASS: mainless Agent editing, persistence, main selection, deletion, user Undo/Redo and restart; ${directory}`)
} catch (error) {
  if (application) console.error('Compile observations', await (await application.firstWindow()).evaluate(() => window.compileObservations))
  if (application) await (await application.firstWindow()).screenshot({ path: join(directory, 'failure.png') }).catch(() => undefined)
  console.error(`Evidence: ${directory}`)
  throw error
} finally { await application?.close() }
