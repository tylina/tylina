import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { runExternalCodex } from './run-external-codex.mjs'

if (process.env.TYLINA_REAL_EXTERNAL_AGENT !== '1') throw new Error('Set TYLINA_REAL_EXTERNAL_AGENT=1 to run the real Codex acceptance')
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport, getDefaultEnvironment } = require('@modelcontextprotocol/client/stdio')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-live-codex-')))
console.log(`Live Agent evidence: ${directory}`)
const project = join(directory, 'project'), capture = join(directory, 'acp-setup.ndjson')
const connectionFile = join(directory, 'mcp.json')
const run = promisify(execFile)
await writeFile(join(directory, 'package.json'), JSON.stringify({ name: 'live-agent-acceptance', private: true, type: 'module' }))
const { stdout: pack } = await run('npm', ['pack', join(root, 'release/npm/sdk'), '--pack-destination', directory, '--json', '--ignore-scripts'],
  { cwd: directory, timeout: 120_000 })
await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', join(directory, JSON.parse(pack)[0].filename)],
  { cwd: directory, timeout: 120_000 })
await mkdir(join(project, '.agents/skills'), { recursive: true })
await cp(join(root, 'integrations/tylina-skill/skills/tylina'), join(project, '.agents/skills/tylina'), { recursive: true })
const main = join(project, 'main.typ'), original = 'Human preface. Our results are useful.\n'
await writeFile(main, '')
await writeFile(join(project, 'preserve.txt'), 'Leave this unrelated file alone.\n')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'), TYLINA_ACP_MCP_CAPTURE_PATH: capture,
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application, client
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), main], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const ready = () => expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await ready()
  // Capture only the app's normal session-scoped launch grant; all document commands and state
  // below travel through the production stdio MCP service and renderer control channel.
  await page.evaluate(async ({ executable, fixture }) => {
    await window.tylina.workspaceAgent.saveConfiguredAgent({ id: null, name: 'Live selection acceptance', command: executable, args: [fixture] })
  }, { executable: process.execPath, fixture: join(root, 'apps/desktop/tests/fixtures/acp-mcp-agent.mjs') })
  const bounds = await page.locator('.documentChromeSurface').boundingBox()
  await page.mouse.move(bounds.x + bounds.width - 10, bounds.y + 12)
  await page.locator('.agentButton').click()
  await page.getByRole('button', { name: /Live selection acceptance/ }).click()
  const composer = page.locator('.workspaceAgentComposer textarea')
  await expect(composer).toBeEnabled({ timeout: 30_000 })
  const definitions = (await readFile(capture, 'utf8')).trim().split('\n').map(JSON.parse)
  const definition = definitions.find((entry) => entry.method === 'session/new').params.mcpServers.find((server) => server.name === 'Tylina')
  await rm(capture) // Do not retain the launch token in the evidence directory.
  const grantedEnv = Object.fromEntries(definition.env.map(({ name, value }) => [name, value]))
  client = new Client({ name: 'live-selection-verification', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: definition.command, args: definition.args, cwd: project,
    env: { ...getDefaultEnvironment(), ...grantedEnv }, stderr: 'ignore' }))
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ['tylina'])
  const call = async (command, args = {}) => {
    const result = await client.callTool({ name: 'tylina', arguments: { command, args } })
    assert.notEqual(result.isError, true, `Failed command: ${command}`)
    return result.structuredContent
  }
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.insertText(original)
  await expect.poll(async () => await readFile(main, 'utf8')).toBe(original)
  await ready()
  await bridge.focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  for (let i = 0; i < 'useful'.length; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await call('editor.state')).selection?.text).toBe('useful')
  await composer.focus()
  await expect(composer).toBeFocused()
  const selected = (await call('editor.state')).selection
  assert.equal(selected.kind, 'source'); assert.equal(selected.text, 'useful')
  await page.screenshot({ path: join(directory, 'selected-before.png') })
  // Use the independently installed SDK with a private standard MCP connection file.
  // The model's launch configuration contains only its path, never the editor's credential values.
  await writeFile(connectionFile, JSON.stringify({ mcpServers: { tylina: { type: 'stdio',
    command: definition.command, args: definition.args, env: grantedEnv, cwd: project } } }), { mode: 0o600 })
  const agentEnv = { ...process.env }; delete agentEnv.TYLINA_MCP_URL; delete agentEnv.TYLINA_MCP_TOKEN
  await runExternalCodex({ directory, project, env: agentEnv,
    mcp: { command: process.execPath, args: [join(directory, 'node_modules/tylina-sdk/dist/cli.js'), 'mcp', '--connection', connectionFile],
      required: true, startup_timeout_sec: 30, tool_timeout_sec: 120, default_tools_approval_mode: 'approve' },
    prompt: `Use $tylina with the connected live editor. Replace only the word I currently selected with "valuable".
Do not infer my selection from disk contents or ask me to paste it. Discover and read the editor's actual selection.
Preserve all other text and files. Use your ordinary file editing tool for the change, then validate through Tylina and inspect the rendered page.
Finish by stating what you selected, changed and verified. Do not switch documents or open a standalone workspace.` })
  const events = (await readFile(join(directory, 'events.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse)
  assert.ok(events.some((event) => event.type === 'turn.completed'))
  const calls = events.filter((event) => event.type === 'item.completed' && event.item?.type === 'mcp_tool_call').map((event) => event.item)
  const successful = calls.filter((call) => call.tool === 'tylina' && call.status === 'completed' && call.result?.isError !== true)
  const commands = successful.map((call) => call.arguments?.command)
  for (const command of ['editor.state', 'document.validate']) assert.ok(commands.includes(command), `Missing ${command}`)
  const state = successful.find((call) => call.arguments.command === 'editor.state')?.result?.structured_content
  assert.equal(state.selection.text, 'useful')
  assert.equal(state.selection.start, selected.start); assert.equal(state.selection.end, selected.end)
  assert.ok(!commands.some(command => command?.startsWith('file.')), 'Tylina must not duplicate the harness file tools')
  assert.ok(events.some(event => event.type === 'item.completed' && ['file_change', 'command_execution'].includes(event.item?.type)),
    'The Agent must use its own harness to edit source')
  const render = successful.find((call) => ['render.page', 'render.overview'].includes(call.arguments.command))
  assert.ok(render?.result?.content.some((item) => item.type === 'image'), 'Agent did not receive the rendered document')
  const expected = original.replace('useful', 'valuable')
  await expect.poll(() => readFile(main, 'utf8')).toBe(expected)
  await expect.poll(() => readFile(main, 'utf8')).toBe(expected)
  assert.equal(await readFile(join(project, 'preserve.txt'), 'utf8'), 'Leave this unrelated file alone.\n')
  await ready()
  await expect(page.getByText(/Typing new content/u)).toHaveCount(0, { timeout: 20_000 })
  await page.screenshot({ path: join(directory, 'edited-after.png') })
  await bridge.focus()
  let undoSteps = 0
  while (await readFile(main, 'utf8') !== original && undoSteps < 3) {
    const beforeUndo = await readFile(main, 'utf8')
    await page.keyboard.press('ControlOrMeta+Z')
    await expect.poll(() => readFile(main, 'utf8')).not.toBe(beforeUndo)
    undoSteps++
  }
  assert.equal(await readFile(main, 'utf8'), original, 'Native edits must remain undoable')
  for (let index = 0; index < undoSteps; index++) {
    const beforeRedo = await readFile(main, 'utf8')
    await page.keyboard.press('ControlOrMeta+Shift+Z')
    await expect.poll(() => readFile(main, 'utf8')).not.toBe(beforeRedo)
  }
  await expect.poll(() => readFile(main, 'utf8')).toBe(expected)
  assert.deepEqual(await call('workspace.save'), { saved: true })
  await expect.poll(() => readFile(main, 'utf8')).toBe(expected)
  assert.deepEqual(errors, [])
  await writeFile(join(directory, 'summary.json'), JSON.stringify({ commands, selection: selected,
    before: original, after: expected, undoRedo: true, undoSteps, completedAt: new Date().toISOString() }, null, 2))
  console.log(`PASS: real Codex discovered the live selection after chat focus, edited it precisely, rendered, saved and preserved user Undo/Redo; ${directory}`)
} catch (error) {
  if (application) await (await application.firstWindow()).screenshot({ path: join(directory, 'failure.png') }).catch(() => undefined)
  throw error
} finally {
  await client?.close()
  await application?.close()
  await rm(capture, { force: true })
  await rm(connectionFile, { force: true })
}
