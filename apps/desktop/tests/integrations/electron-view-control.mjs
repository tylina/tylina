import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-view-control-')))
const path = join(directory, 'Views.typ'), original = '= Shared application controls\n\nHuman source stays unchanged.\n#pagebreak()\n= Second page'
await writeFile(path, original)
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  // Cancellation crosses contextBridge as an id, never as an AbortSignal object.
  // The renderer listener's state tests cover aborting the matching pending operation.
  await page.evaluate(() => {
    window.cancelledDocumentRequests = []
    window.unsubscribeDocumentCancel = window.tylina.documentToolControl.onCancel((id) => {
      window.cancelledDocumentRequests.push(id)
    })
  })
  await application.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents
    contents.send('tylina:mcp-control:cancel', { invalid: true })
    contents.send('tylina:mcp-control:cancel', 'real-context-bridge-cancel')
  })
  await expect.poll(() => page.evaluate(() => window.cancelledDocumentRequests)).toEqual(['real-context-bridge-cancel'])
  await page.evaluate(() => window.unsubscribeDocumentCancel())
  // Exercise the real main/preload/renderer control channel, without a second renderer state or test-only command API.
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
  assert.equal((await control({ kind: 'get-view-state' })).state.mode, 'document')
  for (const change of [
    { target: 'mode', value: 'split' }, { target: 'workspace', value: false },
    { target: 'workspace', value: false }, { target: 'slides', value: true },
    { target: 'slides', value: false }, { target: 'templates', value: true },
    { target: 'templates', value: false }, { target: 'agent', value: true },
    { target: 'agent', value: false }, { target: 'terminal', value: true },
    { target: 'terminal', value: false }, { target: 'workspace', value: true }
  ]) {
    const result = await control({ kind: 'set-view', change })
    assert.equal(result.state[change.target], change.value)
    if (change.target === 'templates') await expect(page.locator('.templateGalleryOverlay')).toHaveCount(change.value ? 1 : 0)
    if (change.target === 'agent' || change.target === 'terminal') {
      await expect(page.locator('.workspaceTerminalLayout')).toHaveAttribute(`data-${change.target}-open`, String(change.value))
    }
  }
  await expect(page.getByTestId('monaco-source-editor')).toBeVisible()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-workspace-sidebar-collapsed', 'false')
  for (const value of ['workspaces', 'files']) {
    assert.equal((await control({ kind: 'set-view', change: { target: 'workspaceView', value } })).state.workspaceView, value)
    await expect(page.locator('.workspaceSidebarBody')).toHaveAttribute('data-sidebar-view', value)
  }
  for (const value of ['outline', 'thumbnails', 'labels', 'bibliography', 'nodes', 'none']) {
    assert.equal((await control({ kind: 'set-view', change: { target: 'sidebarTool', value } })).state.sidebarTool, value)
    if (value !== 'none') await expect(page.locator('.workspaceSidebarToolContent')).toHaveAttribute('data-tool',
      ['outline', 'thumbnails'].includes(value) ? 'outline' : ['labels', 'bibliography'].includes(value) ? 'bibliography' : value)
  }
  await assert.rejects(control({ kind: 'set-view', change: { target: 'sidebarTool', value: 'git' } }), /Git is unavailable/)
  await assert.rejects(control({ kind: 'set-view', change: { target: 'history', value: 'git' } }), /Git history is unavailable/)
  for (const value of [1.5, 1]) {
    assert.equal((await control({ kind: 'set-view', change: { target: 'zoom', value } })).state.zoom, value)
    await expect(page.locator('[data-preview-zoom]')).toHaveAttribute('data-preview-zoom', String(value))
  }
  const sourceInput = page.getByTestId('monaco-source-editor').locator('textarea')
  await sourceInput.focus()
  for (const value of ['edits', 'closed']) {
    assert.equal((await control({ kind: 'set-view', change: { target: 'history', value } })).state.history, value)
    await expect(page.locator('.workspaceHistoryTool')).toHaveCount(value === 'closed' ? 0 : 1)

  }
  await expect(sourceInput).toBeFocused()
  const present = (command) => control({ kind: 'presenter-control', command })
  assert.equal((await present({ action: 'state' })).state.stage, 'idle')
  const launch = (await present({ action: 'start' })).state
  assert.ok(['preparing', 'active'].includes(launch.stage))
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  const playing = (await present({ action: 'state' })).state
  assert.equal(playing.operationId, launch.operationId)
  assert.equal(playing.pageCount, 2)
  await present({ action: 'jump', operationId: launch.operationId, page: 2 })
  await expect(page.locator('.presenterSpeakerStatus')).toContainText('2 / 2')
  await assert.rejects(present({ action: 'stop', operationId: 'obsolete' }), /presentation changed/)
  await page.screenshot({ path: join(root, '.benchmarks/electron-agent-presenter.png') })
  assert.equal((await present({ action: 'stop', operationId: launch.operationId })).state.stage, 'idle')
  await expect(page.getByTestId('presenter-speaker')).toBeHidden()
  await expect.poll(async () => (await application.windows()).length).toBe(1)
  assert.equal(await readFile(path, 'utf8'), original)
  await page.screenshot({ path: join(root, '.benchmarks/electron-view-control.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: real Electron view owners, sidebars, anchored zoom/reset, edit history, scoped presenter commands, unavailable Git rejection, restored focus and unchanged source')
} finally {
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
