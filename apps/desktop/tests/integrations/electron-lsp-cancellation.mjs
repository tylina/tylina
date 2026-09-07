import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-lsp-ui-')))
const path = join(directory, 'main.typ')
const original = '= Current document\n\nHuman writing remains available.'
await writeFile(path, original)
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist'),
  TYLINA_TINYMIST_LSP_COMMAND: join(root, 'release/npm/native-darwin-arm64/runtime/tinymist') }
delete env.ELECTRON_RUN_AS_NODE
if (process.platform === 'win32') throw new Error('This fault injection requires SIGSTOP')
let application, page
let stopped = []
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  page = await application.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  // Use the production Agent view channel to open the same Source surface as the native menu.
  await application.evaluate(async ({ BrowserWindow, ipcMain }, directory) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents, requestId = crypto.randomUUID()
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { ipcMain.removeListener('tylina:mcp-control:response', receive); reject(new Error('Split timed out')) }, 8000)
      const receive = (event, response) => {
        if (event.sender !== contents || response.requestId !== requestId) return
        clearTimeout(timeout); ipcMain.removeListener('tylina:mcp-control:response', receive)
        if (!response.ok) reject(new Error(response.error)); else resolve(response.result)
      }
      ipcMain.on('tylina:mcp-control:response', receive)
      contents.send('tylina:mcp-control:request', { kind: 'set-view', change: { target: 'mode', value: 'split' },
        requestId, workspaceIdentityPath: directory })
    })
  }, directory)
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 120, y: 15 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type('\n#tex', { delay: 30 })
  await page.keyboard.press('Control+Space')
  await expect(page.locator('.suggest-widget')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.suggest-widget')).toContainText('text')
  await page.keyboard.press('Escape')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
  // Freeze only this test application's real LSP, reproducing a silent server without a timing benchmark.
  const children = execFileSync('pgrep', ['-P', String(application.process().pid)], { encoding: 'utf8' }).trim().split('\n').map(Number)
  stopped = children.filter((pid) => basename(execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' }).trim()) === 'tinymist')
  assert.equal(stopped.length, 1)
  for (const pid of stopped) process.kill(pid, 'SIGSTOP')
  await page.evaluate((uri) => {
    window.lspResets = []
    window.tylina.sourceEditorLanguageService.onReset((event) => window.lspResets.push(event))
    window.longLspResult = null
    window.tylina.sourceEditorLanguageService.request({ method: 'textDocument/hover',
      params: { textDocument: { uri }, position: { line: 0, character: 3 } } })
      .then((value) => { window.longLspResult = { value } }, (error) => { window.longLspResult = { error: error.message } })
  }, pathToFileURL(path).href)
  const notice = page.getByTestId('engine-operation')
  await expect(notice).toBeVisible({ timeout: 10_000 })
  assert.equal(await page.evaluate(() => window.longLspResult), null)
  await page.screenshot({ path: join(root, '.benchmarks/electron-lsp-cancel-pending.png') })
  await notice.getByRole('button').click()
  await expect.poll(() => page.evaluate(() => window.lspResets)).toEqual([{}])
  await expect.poll(() => page.evaluate(() => window.longLspResult)).toEqual({ value: { '$tylina:engine-cancelled': true } })
  await expect(notice).toHaveCount(0)
  await expect.poll(() => {
    try { process.kill(stopped[0], 0); return false } catch (error) { return error.code === 'ESRCH' }
  }).toBe(true)
  await source.click({ position: { x: 120, y: 15 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('Writing after cancellation.')
  await page.keyboard.type('\n#tex', { delay: 30 })
  await page.keyboard.press('Control+Space')
  await expect(page.locator('.suggest-widget')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.suggest-widget')).toContainText('text')
  await page.keyboard.press('Escape')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 15_000 })
  await expect(page.locator('.typst-doc')).toContainText('Writing after cancellation.')
  await expect.poll(() => readFile(path, 'utf8')).toBe(`${original}\nWriting after cancellation.\n`)
  await page.screenshot({ path: join(root, '.benchmarks/electron-lsp-cancel-recovered.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: Electron real native LSP slow notice, UI cancellation, reset, completion, preview and saved edits')
} catch (error) {
  await page?.screenshot({ path: join(root, '.benchmarks/electron-lsp-cancel-failed.png') }).catch(() => {})
  throw error
} finally {
  for (const pid of stopped) { try { process.kill(pid, 'SIGCONT') } catch {} }
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
