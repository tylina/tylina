import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-presenter-cancel-')))
const path = join(directory, 'Views.typ'), original = '= Shared application controls\n\nHuman source stays unchanged.\n#pagebreak()\n= Second page'
await writeFile(path, original)
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist'),
  TYLINA_TINYMIST_LSP_COMMAND: join(root, 'release/npm/native-darwin-arm64/runtime/tinymist') }
delete env.ELECTRON_RUN_AS_NODE
if (process.platform === 'win32') throw new Error('This fault injection requires SIGSTOP')
let application, stopped = []
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  const editorWindowId = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id)
  const control = (request) => application.evaluate(async ({ BrowserWindow, ipcMain }, { request, directory, editorWindowId }) => {
    const window = BrowserWindow.fromId(editorWindowId)
    if (!window) throw new Error('The editor window closed')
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
  }, { request, directory, editorWindowId })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const present = (command) => control({ kind: 'presenter-control', command })
  const first = (await present({ action: 'start' })).state
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  await present({ action: 'stop', operationId: first.operationId })
  await expect.poll(async () => (await application.windows()).length).toBe(1)
  // Freeze only the language process owned by this temporary application, after real notes initialization.
  const children = execFileSync('pgrep', ['-P', String(application.process().pid)], { encoding: 'utf8' }).trim().split('\n').map(Number)
  stopped = children.filter((pid) => basename(execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' }).trim()) === 'tinymist')
  assert.equal(stopped.length, 1)
  process.kill(stopped[0], 'SIGSTOP')
  const next = (await present({ action: 'start' })).state
  await expect(page.getByRole('status').filter({ hasText: 'Preparing presentation' })).toBeVisible()
  // The real notes request must own the language operation before cancelling through Presenter.
  await expect(page.getByTestId('engine-operation')).toBeVisible({ timeout: 10_000 })
  assert.equal((await present({ action: 'state' })).state.stage, 'preparing')
  await page.screenshot({ path: join(root, '.benchmarks/electron-presenter-cancel-pending.png') })
  assert.equal((await present({ action: 'stop', operationId: next.operationId })).state.stage, 'idle')
  await expect(page.getByTestId('engine-operation')).toHaveCount(0)
  await expect.poll(() => {
    try { process.kill(stopped[0], 0); return false } catch (error) { return error.code === 'ESRCH' }
  }).toBe(true)
  stopped = []
  await expect.poll(async () => (await application.windows()).length).toBe(1)
  // The replacement server must initialize and produce another real deck, with the editor source intact.
  const recovered = (await present({ action: 'start' })).state
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.presenterSpeakerStatus')).toContainText('1 / 2')
  await present({ action: 'stop', operationId: recovered.operationId })
  await control({ kind: 'set-view', change: { target: 'mode', value: 'split' } })
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 120, y: 15 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\nHuman editing after cancellation.')
  await expect.poll(() => readFile(path, 'utf8')).toBe(original + '\nHuman editing after cancellation.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await expect(page.locator('.typst-doc').first()).toBeVisible()
  await page.screenshot({ path: join(root, '.benchmarks/electron-presenter-cancel-recovered.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: Presenter cancellation stops its stalled real LSP through contextBridge, releases its audience, restarts and preserves source editing')
} finally {
  for (const pid of stopped) { try { process.kill(pid, 'SIGCONT') } catch {} }
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
