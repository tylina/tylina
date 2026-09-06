import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-document-control-')))
const source = '= Native document\n\nShared document control.'
await writeFile(join(directory, 'main.typ'), source)
await writeFile(join(directory, 'other.typ'), '= Another native document\n\nReal renderer export.')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: process.env.TYLINA_TINYMIST_SIDECAR || join(root, 'target/release',
    process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
let page
try {
  application = await _electron.launch({ executablePath: require('electron'),
    args: [join(root, 'apps/desktop'), join(directory, 'main.typ')], env, timeout: 60_000 })
  page = await application.firstWindow()
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  // The real main -> preload -> renderer -> main transport, with real workspace and Tinymist.
  // Only the caller is an acceptance driver instead of a model's MCP subprocess.
  const control = (request) => application.evaluate(({ BrowserWindow, ipcMain }, request) => new Promise((resolve, reject) => {
    const window = BrowserWindow.getAllWindows().find((window) => window.isVisible())
    if (!window) { reject(new Error('No editor window')); return }
    const requestId = crypto.randomUUID()
    const receive = (event, response) => {
      if (event.sender !== window.webContents || response.requestId !== requestId) return
      clearTimeout(timer); ipcMain.off('tylina:mcp-control:response', receive)
      response.ok ? resolve(response.result) : reject(new Error(response.error))
    }
    const timer = setTimeout(() => {
      ipcMain.off('tylina:mcp-control:response', receive)
      reject(new Error('The renderer did not answer document control'))
    }, 30_000)
    ipcMain.on('tylina:mcp-control:response', receive)
    window.webContents.send('tylina:mcp-control:request', { ...request, requestId })
  }), { workspaceIdentityPath: directory, ...request })
  assert.deepEqual(await control({ kind: 'get-current-main-file' }), { kind: 'get-current-main-file', mainFile: 'main.typ' })
  assert.deepEqual(await control({ kind: 'set-main-file', mainFileRelativePath: 'other.typ' }),
    { kind: 'set-main-file', previousMainFile: 'main.typ', mainFile: 'other.typ' })
  const destinationPath = join(directory, 'Native.pdf')
  assert.deepEqual(await control({ kind: 'export-document', mainFileRelativePath: 'other.typ',
    format: 'pdf', destinationPath, destinationRelativePath: 'Native.pdf', overwrite: false, ppi: 144 }),
  { kind: 'export-document', format: 'pdf', paths: ['Native.pdf'] })
  assert.equal((await readFile(destinationPath)).subarray(0, 5).toString(), '%PDF-')
  await assert.rejects(control({ kind: 'get-current-main-file', workspaceIdentityPath: join(directory, 'unrelated') }), /not active/u)
  await control({ kind: 'set-main-file', mainFileRelativePath: 'main.typ' })
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), source)
  await page.mouse.move(1000, 24)
  await page.getByRole('button', { name: 'Agent', exact: true }).click()
  await expect(page.locator('.workspaceAgentDock')).toBeVisible()
  await page.screenshot({ path: join(root, '.benchmarks/electron-document-control.png') })
  console.log('PASS Electron: independent document control, main changes, actual PDF export, stale workspace rejection and native Agent icon')
} finally {
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
