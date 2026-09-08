import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-admission-')))
const path = join(directory, 'main.typ'), chapter = join(directory, 'chapter.typ')
const original = '= Original document\n\nHuman text.', chapterText = '= Another document\n\nRead without changing History.'
await writeFile(path, original); await writeFile(chapter, chapterText)
await writeFile(join(directory, 'resource.bin'), Buffer.from([0, 255, 2, 3]))
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const ready = () => expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await ready()
  const readBytes = (file) => page.evaluate(async ({ directory, file }) => {
    const result = await window.tylina.workspacePersistence.readWorkspaceFile({ rootPath: directory, path: `${directory}/${file}` })
    return result ? { bytes: Array.from(result.bytes), version: result.version } : null
  }, { directory, file })
  assert.deepEqual((await readBytes('resource.bin')).bytes, [0, 255, 2, 3])
  assert.equal(Buffer.from((await readBytes('main.typ')).bytes).toString('utf8'), original)
  assert.equal(await readBytes('absent.typ'), null)
  const control = (request) => application.evaluate(async ({ BrowserWindow, ipcMain }, { request, directory }) => {
    const window = BrowserWindow.getAllWindows()[0]
    const requestId = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { ipcMain.removeListener('tylina:mcp-control:response', receive); reject(new Error('View control timed out')) }, 8_000)
      const receive = (event, response) => {
        if (event.sender !== window.webContents || response.requestId !== requestId) return
        clearTimeout(timeout)
        ipcMain.removeListener('tylina:mcp-control:response', receive)
        if (!response.ok) reject(new Error(response.error))
        else resolve(response.result)
      }
      ipcMain.on('tylina:mcp-control:response', receive)
      window.webContents.send('tylina:mcp-control:request', { ...request, requestId, workspaceIdentityPath: directory })
    })
  }, { request, directory })
  await expect.poll(async () => {
    try { return (await control({ kind: 'get-current-main-file' })).mainFile } catch { return null }
  }, { timeout: 20_000 }).toBe('main.typ')
  await ready()
  await control({ kind: 'set-view', change: { target: 'mode', value: 'split' } })
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type(' typed')
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 20_000 }).toBe(original + ' typed')
  await ready()
  // The second file has never been opened by the editor. The real native control channel
  // materializes it, preserving the first file's model and authored Undo stack.
  await control({ kind: 'set-main-file', mainFileRelativePath: 'chapter.typ' })
  await expect(source).toContainText('Read without changing History.')
  await ready()
  await control({ kind: 'set-main-file', mainFileRelativePath: 'main.typ' })
  await expect(source).toContainText('Human text. typed')
  await ready()
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 20_000 }).toBe(original)
  await ready()
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 20_000 }).toBe(original + ' typed')
  await ready()
  assert.equal(await readFile(chapter, 'utf8'), chapterText)
  await expect(page.locator('.workspaceSaveNotice')).toHaveCount(0)
  await page.screenshot({ path: join(root, '.benchmarks/electron-workspace-admission.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: real Electron bounded filesystem byte bridge, lazy file opening, main switches, original source Undo/Redo, exact autosaved bytes and compilation')
} finally {
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
