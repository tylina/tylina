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
const temporary = await realpath(await mkdtemp(join(tmpdir(), 'tylina-agent-files-')))
const directory = join(temporary, 'workspace')
await mkdir(directory)
const main = join(directory, 'main.typ'), chapter = join(directory, 'chapter.typ')
const capture = join(temporary, 'acp-setup.ndjson'), original = '= Coauthoring\n\nHuman text.'
await writeFile(main, original); await writeFile(chapter, 'Original chapter')
await writeFile(join(directory, 'large.typ'), '#lorem(100000)')
await writeFile(join(directory, 'resource.bin'), Buffer.from([0, 255, 2, 3]))
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'app-data'), TYLINA_ACP_MCP_CAPTURE_PATH: capture,
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application, client
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), main], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const ready = () => expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await ready()
  // Configure only the isolated app profile. The protocol fixture captures the real application-generated
  // MCP launch capability; no test-only renderer state or substitute document command service is used.
  await page.evaluate(async ({ directory, executable, fixture }) => {
    const agent = await window.tylina.workspaceAgent.saveConfiguredAgent({ id: null, name: 'Local MCP verification', command: executable, args: [fixture] })
    await window.tylina.workspaceAgent.create({ workspaceRootPath: directory, agentId: agent.id, mainFileRelativePath: 'main.typ' })
  }, { directory, executable: process.execPath, fixture: join(root, 'apps/desktop/tests/fixtures/acp-mcp-agent.mjs') })
  const definitions = (await readFile(capture, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
  const definition = definitions.find((entry) => entry.method === 'session/new').params.mcpServers.find((server) => server.name === 'Tylina')
  assert.ok(definition)
  client = new Client({ name: 'electron-coauthoring-verification', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: definition.command, args: definition.args, cwd: directory,
    env: { ...getDefaultEnvironment(), ...Object.fromEntries(definition.env.map(({ name, value }) => [name, value])) }, stderr: 'ignore' }))
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ['tylina'])
  const call = async (command, args = {}) => {
    const result = await client.callTool({ name: 'tylina', arguments: { command, args } })
    if (result.isError) throw new Error(result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n'))
    assert.ok(result.structuredContent, `Missing receipt: ${command}`)
    return result.structuredContent
  }
  await call('help', { command: 'file.edit' })
  const cancelMain = new AbortController()
  const cancelledMain = assert.rejects(client.callTool({ name: 'tylina', arguments: {
    command: 'document.setMain', args: { file: 'large.typ' }
  } }, { signal: cancelMain.signal }))
  const timer = setTimeout(() => cancelMain.abort(), 100)
  try { await cancelledMain } finally { clearTimeout(timer) }
  assert.equal((await call('editor.state')).mainFile, 'main.typ')
  assert.equal((await call('document.validate')).valid, true)
  await call('view.set', { target: 'mode', value: 'split' })
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 160, y: 12 } })
  // Repeated human navigation remains synchronous while the compiled mirror may yield.
  for (let round = 0; round < 5; round++) {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
    for (const _ of original) await page.keyboard.press('ArrowRight')
    for (const _ of 'Human text.') await page.keyboard.press('Shift+ArrowLeft')
    assert.equal((await call('editor.state')).selection.text, 'Human text.')
  }
  await page.getByRole('button').first().focus()
  assert.equal((await call('editor.state')).selection.text, 'Human text.')
  assert.equal((await call('file.read', { file: 'main.typ' })).text, original)
  assert.deepEqual(errors, [])
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type(' live')
  assert.equal(await readFile(main, 'utf8'), original)
  const live = await call('file.read', { file: 'main.typ' })
  assert.equal(live.text, original + ' live')
  const outline = await call('document.outline')
  assert.equal(outline.valid, true)
  assert.equal(outline.mainFileSha256, live.sha256)
  assert.equal(outline.headings[0].title, 'Coauthoring')
  const rendered = await call('render.page', { page: 1, ppi: 72 })
  assert.equal(rendered.valid, true)
  assert.equal(rendered.mainFileSha256, live.sha256)
  const changed = await call('file.edit', { file: 'main.typ', expectedSha256: live.sha256,
    edits: [{ start: live.text.length, end: live.text.length, text: ' and Agent' }] })
  assert.equal(changed.applied, true); assert.equal(changed.saved, true)
  assert.equal(await readFile(main, 'utf8'), original + ' live and Agent')
  await ready()
  await assert.rejects(call('file.write', { file: 'main.typ', contents: 'Stale replacement', expectedSha256: live.sha256 }), /changed/)
  const listed = await call('file.list', { directory: '' })
  assert.ok(listed.files.some(({ file }) => file === 'chapter.typ'))
  const other = await call('file.read', { file: 'chapter.typ' })
  assert.equal(other.text, 'Original chapter')
  await call('file.edit', { file: 'chapter.typ', expectedSha256: other.sha256, edits: [{ start: 0, end: 8, text: 'Updated' }] })
  assert.equal(await readFile(chapter, 'utf8'), 'Updated chapter')
  assert.deepEqual(await call('workspace.save'), { saved: true })
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(chapter, 'utf8'), { timeout: 15_000 }).toBe('Original chapter')
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => readFile(chapter, 'utf8'), { timeout: 15_000 }).toBe('Updated chapter')
  const created = await call('file.write', { file: 'created.typ', contents: 'Created by Agent', expectedSha256: null })
  assert.equal(created.saved, true)
  assert.equal(await readFile(join(directory, 'created.typ'), 'utf8'), 'Created by Agent')
  const binary = await call('file.read', { file: 'resource.bin' })
  assert.equal(binary.text, null); assert.equal(binary.bytes, 4)
  await call('file.delete', { files: [{ file: 'created.typ', expectedSha256: created.files[0].sha256 },
    { file: 'resource.bin', expectedSha256: binary.sha256 }] })
  await expect.poll(() => readFile(join(directory, 'created.typ')).then(() => false, (error) => error.code === 'ENOENT')).toBe(true)
  await source.click({ position: { x: 160, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(join(directory, 'resource.bin')).catch(() => null), { timeout: 15_000 }).toEqual(Buffer.from([0, 255, 2, 3]))
  await expect.poll(() => readFile(join(directory, 'created.typ'), 'utf8'), { timeout: 15_000 }).toBe('Created by Agent')
  await ready()
  await page.screenshot({ path: join(root, '.benchmarks/electron-agent-files.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: real Electron-generated MCP stdio capability, one tool, live unsaved source, exact edits, stale rejection, lazy discovery, atomic text/resource deletion, Undo/Redo and exact disk persistence')
} catch (error) {
  console.error(error)
  if (application) await (await application.firstWindow()).screenshot({ path: join(root, '.benchmarks/electron-agent-files-failure.png') }).catch(() => undefined)
  throw error
} finally {
  await client?.close()
  if (application) {
    const process = application.process()
    const forceExit = setTimeout(() => process.kill('SIGKILL'), 5000)
    try { await application.close() } finally { clearTimeout(forceExit) }
  }
  await rm(temporary, { recursive: true, force: true })
}
