import { verifyEditAnimation } from '../../../../integrations/dsh-tylina/tests/edit-animation.mjs'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport, getDefaultEnvironment } = require('@modelcontextprotocol/client/stdio')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-external-connection-ui-')))
const project = join(directory, 'project'), configPath = join(directory, 'tylina.mcp.json')
await mkdir(project)
await writeFile(join(project, 'main.typ'), 'Human and Agent write together.')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
const packaged = process.env.TYLINA_PACKAGED_EXECUTABLE
if (packaged) delete env.TYLINA_TINYMIST_SIDECAR
delete env.ELECTRON_RUN_AS_NODE
let application, client
try {
  application = await _electron.launch({ executablePath: packaged ?? require('electron'),
    args: [...(packaged ? [] : [join(root, 'apps/desktop')]), join(project, 'main.typ')], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  // The application, IPC, renderer owner and MCP process are real. Replace only OS dialog
  // responses so this acceptance can choose a temporary private file without desktop automation.
  await application.evaluate(({ dialog }, configPath) => {
    globalThis.connectionDialogs = []
    globalThis.connectionAction = 'export'
    dialog.showMessageBox = async (_window, options) => {
      globalThis.connectionDialogs.push(options)
      return { response: globalThis.connectionAction === 'revoke' ? 1 : 0, checkboxChecked: false }
    }
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: configPath })
  }, configPath)
  const bounds = await page.locator('.documentChromeSurface').boundingBox()
  await page.mouse.move(bounds.x + bounds.width - 10, bounds.y + 12)
  await page.locator('.agentButton').click()
  const connect = page.getByRole('button', { name: /^(Connect external Agent|连接外部 Agent)$/ })
  await expect(connect).toBeVisible()
  await page.screenshot({ path: join(directory, 'connection-button.png') })
  await connect.click()
  await expect.poll(async () => { try { return JSON.parse(await readFile(configPath, 'utf8')).mcpServers.tylina.type } catch { return null } }).toBe('stdio')
  const definition = JSON.parse(await readFile(configPath, 'utf8')).mcpServers.tylina
  const dialogs = await application.evaluate(() => globalThis.connectionDialogs)
  assert.equal(dialogs.length, 1)
  assert.match(dialogs[0].buttons[0], /Export MCP|导出 MCP/)
  client = new Client({ name: 'external-connection-acceptance', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ ...definition,
    env: { ...getDefaultEnvironment(), ...definition.env }, stderr: 'ignore' }))
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ['tylina'])
  const call = async (command, args = {}) => {
    const result = await client.callTool({ name: 'tylina', arguments: { command, args } })
    assert.notEqual(result.isError, true, `Command failed: ${command}`)
    return result.structuredContent
  }
  assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), 'Human and Agent write together.')
  assert.equal((await call('document.validate')).valid, true)
  const rendered = await client.callTool({ name: 'tylina', arguments: {
    command: 'render.page', args: { page: 1, ppi: 72 }
  } })
  assert.notEqual(rendered.isError, true)
  assert.ok(rendered.content.some(item => item.type === 'image'), 'The actual application must return a rendered image')
  await writeFile(join(project, 'main.typ'), 'People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'split' })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'document' })
  await call('workspace.save')
  await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe('People and Agent write together.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe('Human and Agent write together.')
  await verifyEditAnimation({ frame: page, expect, call,
    writeSource: (text) => writeFile(join(project, 'main.typ'), text),
    screenshot: (view) => page.screenshot({ path: join(directory, `animation-${view}.png`) })
  })
  await writeFile(join(project, 'main.typ'), 'People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'split' })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'document' })
  await application.evaluate(() => { globalThis.connectionAction = 'revoke' })
  await connect.click()
  await expect.poll(async () => (await application.evaluate(() => globalThis.connectionDialogs)).length).toBe(2)
  await expect.poll(async () => {
    const result = await client.callTool({ name: 'tylina', arguments: { command: 'workspace.info' } })
    return result.isError
  }).toBe(true)
  const revokedEdit = await client.callTool({ name: 'tylina', arguments: {
    command: 'document.setMain', args: { file: 'main.typ' }
  } })
  assert.equal(revokedEdit.isError, true)
  assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), 'People and Agent write together.')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(directory, 'revoked-and-undone.png') })
  console.log(`PASS: real Electron button exported a usable MCP grant, observed native editing without an AI session, revoked document queries/mutations and preserved Undo; ${directory}`)
} catch (error) {
  if (application) await (await application.firstWindow()).screenshot({ path: join(directory, 'failure.png') }).catch(() => undefined)
  throw error
} finally {
  await client?.close()
  await application?.close()
  await rm(configPath, { force: true })
}
