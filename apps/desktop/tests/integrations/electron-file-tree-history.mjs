import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-file-tree-history-')))
const project = join(directory, 'project'), main = join(project, 'main.typ'), renamed = join(project, 'renamed.typ')
await mkdir(project); await writeFile(main, '= Original\n')
await mkdir(join(project, 'chapters'))
const image = join(project, 'image.png'), renamedImage = join(project, 'renamed.png'), imageBytes = Buffer.from([0, 255, 128, 13, 10])
await writeFile(image, imageBytes)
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
}, { request, project })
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
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  await app.evaluate(({ dialog, BrowserWindow }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
    BrowserWindow.getAllWindows()[0].webContents.send('tylina:application-menu:open-workspace-item', 'workspace')
  }, project)
  await expect.poll(async () => {
    try { return (await control({ kind: 'get-current-main-file' })).mainFile } catch { return undefined }
  }, { timeout: 20_000 }).toBe(null)
  await control({ kind: 'set-main-file', mainFileRelativePath: 'main.typ' })
  await control({ kind: 'set-view', change: { target: 'workspace', value: true } })
  await control({ kind: 'set-view', change: { target: 'workspaceView', value: 'files' } })
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('tylina.display.split-view').click())
  const source = page.getByTestId('monaco-source-editor')
  await expect(source).toContainText('Original')
  await source.click({ position: { x: 150, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End'); await page.keyboard.type('x')
  await expect.poll(() => readFile(main, 'utf8')).toBe('= Original\nx')
  await page.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename', exact: true }).fill('renamed.typ')
  await page.getByRole('textbox', { name: 'Rename', exact: true }).press('Enter')
  await expect.poll(() => readFile(renamed, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await history(false)
  await expect.poll(() => readFile(main, 'utf8').catch(() => null), { timeout: 15_000 }).toBe('= Original\nx')
  await expect.poll(() => readFile(renamed).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  assert.equal((await control({ kind: 'get-current-main-file' })).mainFile, 'main.typ')
  await history(false)
  await expect.poll(() => readFile(main, 'utf8')).toBe('= Original\n')
  await history(true); await history(true)
  await expect.poll(() => readFile(renamed, 'utf8').catch(() => null)).toBe('= Original\nx')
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
  await history(false)
  await expect.poll(() => readFile(renamed, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect.poll(() => readFile(movedMain).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await history(true)
  await expect.poll(() => readFile(movedMain, 'utf8').catch(() => null)).toBe('= Original\nx')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await page.screenshot({ path: join(root, '.benchmarks/electron-file-tree-history.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: real file-tree main rename, binary rename/deletion, atomic Undo/Redo, earlier human history and exact disk bytes')
} catch (error) {
  if (app) await (await app.firstWindow()).screenshot({ path: join(root, '.benchmarks/electron-file-tree-history-failure.png') }).catch(() => {})
  throw error
} finally { await app?.close(); await rm(directory, { recursive: true, force: true }) }
