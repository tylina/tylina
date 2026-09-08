import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport, getDefaultEnvironment } = require('@modelcontextprotocol/client/stdio')
const temporary = await realpath(await mkdtemp(join(tmpdir(), 'tylina-agent-draft-')))
const initial = join(temporary, 'initial.typ'), capture = join(temporary, 'acp.ndjson')
await writeFile(initial, 'Initial document')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'profile'), TYLINA_ACP_MCP_CAPTURE_PATH: capture,
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let app, client, configuredAgentId
const launch = args => _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), ...args], env })
const menu = label => app.evaluate(({ Menu }, label) => {
  const visit = menu => { for (const item of menu.items) {
    if (item.label === label) { item.click(); return true }
    if (item.submenu && visit(item.submenu)) return true
  } }
  if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
}, label)
const connect = async (page, workspaceRootPath) => {
  configuredAgentId = await page.evaluate(async ({ workspaceRootPath, command, fixture, configuredAgentId }) => {
    const agentId = configuredAgentId ?? (await window.tylina.workspaceAgent.saveConfiguredAgent({ id: null, name: 'Draft MCP verification', command, args: [fixture] })).id
    await window.tylina.workspaceAgent.create({ workspaceRootPath, agentId, mainFileRelativePath: 'main.typ' })
    return agentId
  }, { workspaceRootPath, configuredAgentId, command: process.execPath, fixture: join(root, 'apps/desktop/tests/fixtures/acp-mcp-agent.mjs') })
  const request = (await readFile(capture, 'utf8')).trim().split('\n').map(JSON.parse).filter(item => item.method === 'session/new').at(-1).params
  const definition = request.mcpServers.find(server => server.name === 'Tylina')
  client = new Client({ name: 'draft-acceptance', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: definition.command, args: definition.args, cwd: request.cwd,
    env: { ...getDefaultEnvironment(), ...Object.fromEntries(definition.env.map(({ name, value }) => [name, value])) }, stderr: 'ignore' }))
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['tylina'])
  return request.cwd
}
const call = async (command, args = {}) => {
  const result = await client.callTool({ name: 'tylina', arguments: { command, args } })
  if (result.isError) throw new Error(result.content.filter(item => item.type === 'text').map(item => item.text).join('\n'))
  assert.ok(result.structuredContent, `Missing command receipt: ${command}`)
  return result.structuredContent
}
try {
  app = await launch([initial])
  let page = await app.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => {
    const session = await page.evaluate(() => window.tylina.workspacePersistence.loadSession())
    const workspace = session?.workspaces.find(item => item.rootPath === session.currentWorkspaceRootPath)
    return session?.currentRecentEntryKind === 'file' && workspace?.files[workspace.mainFilePath]?.contents
  }, { timeout: 15_000 }).toBe('Initial document')
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => { throw new Error('Draft persistence must not open Save As') } })
  await menu('New')
  await expect.poll(async () => (await page.evaluate(() => window.tylina.workspacePersistence.loadSession()))?.currentRecentEntryKind,
    { timeout: 15_000 }).toBe('untitled')
  if (!await page.getByTestId('monaco-source-editor').isVisible()) await menu('Split View')
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('= Draft\n\nHuman text.')
  let draft
  await expect.poll(async () => {
    const session = await page.evaluate(() => window.tylina.workspacePersistence.loadSession())
    draft = session?.workspaces.find(workspace => workspace.rootPath === session.currentWorkspaceRootPath)
    return session?.currentRecentEntryKind === 'untitled' && draft?.files[draft.mainFilePath]?.contents
  }, { timeout: 15_000 }).toBe('= Draft\n\nHuman text.')
  const physical = await connect(page, draft.rootPath)
  assert.notEqual(physical, draft.rootPath)
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  const context = await call('editor.state')
  assert.equal(context.selection.text, '= Draft\n\nHuman text.')
  const changed = await call('file.edit', { file: 'main.typ', expectedSha256: context.selection.sourceSha256,
    edits: [{ start: 9, end: 14, text: 'Agent' }] })
  assert.equal(changed.applied, true); assert.equal(changed.saved, true)
  assert.deepEqual(await call('workspace.save'), { saved: true })
  const authored = (await call('file.read', { file: 'main.typ' })).text
  assert.equal(authored, '= Draft\n\nAgent text.')
  assert.equal(await readFile(join(physical, 'main.typ'), 'utf8'), authored)
  const created = await call('file.write', { file: 'chapter.typ', contents: '= Chapter\n\nAdditional text.', expectedSha256: null })
  assert.equal(created.saved, true)
  assert.equal((await call('document.validate')).valid, true)
  const deleted = await call('file.delete', { files: [{ file: 'chapter.typ', expectedSha256: created.files[0].sha256 }] })
  assert.equal(deleted.saved, true)
  await assert.rejects(readFile(join(physical, 'chapter.typ')), { code: 'ENOENT' })
  await menu('Undo')
  await expect.poll(() => readFile(join(physical, 'chapter.typ'), 'utf8').catch(() => null)).toBe('= Chapter\n\nAdditional text.')
  await menu('Redo')
  await expect.poll(() => readFile(join(physical, 'chapter.typ')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await page.screenshot({ path: join(root, '.benchmarks/electron-agent-draft.png') })
  await client.close(); client = undefined
  await app.close(); app = undefined
  app = await launch([]); page = await app.firstWindow()
  page.on('pageerror', error => errors.push(error.message))
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  const restored = await page.evaluate(() => window.tylina.workspacePersistence.loadSession())
  assert.equal(restored.currentWorkspaceRootPath, draft.rootPath)
  assert.equal(restored.currentRecentEntryKind, 'untitled')
  const restoredDraft = restored.workspaces.find(workspace => workspace.rootPath === draft.rootPath)
  assert.equal(restoredDraft.files[restoredDraft.mainFilePath].contents, authored)
  await connect(page, draft.rootPath)
  assert.equal((await call('file.read', { file: 'main.typ' })).text, authored)
  assert.equal((await call('document.validate')).valid, true)
  assert.equal((await call('file.write', { file: 'notes.txt', contents: 'Notes without a main', expectedSha256: null })).saved, true)
  const beforeDelete = await call('file.read', { file: 'main.typ' })
  assert.equal((await call('file.delete', { files: [{ file: 'main.typ', expectedSha256: beforeDelete.sha256 }] })).saved, true)
  await assert.rejects(readFile(join(physical, 'main.typ')), { code: 'ENOENT' })
  await menu('Undo')
  await expect.poll(() => readFile(join(physical, 'main.typ'), 'utf8').catch(() => null)).toBe(authored)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await menu('Redo')
  await expect.poll(() => readFile(join(physical, 'main.typ')).then(() => false, error => error.code === 'ENOENT')).toBe(true)
  await client.close(); client = undefined
  await app.close(); app = undefined
  app = await launch([]); page = await app.firstWindow()
  page.on('pageerror', error => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toBeVisible({ timeout: 30_000 })
  const mainless = await page.evaluate(() => window.tylina.workspacePersistence.loadSession())
  assert.equal(mainless.currentWorkspaceRootPath, draft.rootPath)
  assert.equal(mainless.currentRecentEntryKind, 'untitled')
  const mainlessDraft = mainless.workspaces.find(workspace => workspace.rootPath === draft.rootPath)
  assert.equal(mainlessDraft.mainFilePath, null)
  assert.equal(mainlessDraft.files[`${draft.rootPath}/main.typ`], undefined)
  assert.equal(mainlessDraft.files[`${draft.rootPath}/notes.txt`].contents, 'Notes without a main')
  await page.screenshot({ path: join(root, '.benchmarks/electron-agent-mainless-draft.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: real Draft MCP selection, exact edit, main creation/deletion, Undo/Redo, native storage and mainless restart without Save As')
} catch (error) {
  if (app) await (await app.firstWindow()).screenshot({ path: join(root, '.benchmarks/electron-agent-draft-failure.png') }).catch(() => {})
  throw error
} finally {
  await client?.close(); await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
