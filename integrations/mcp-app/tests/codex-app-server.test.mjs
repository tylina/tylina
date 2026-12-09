import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, mkdir, realpath, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VIEW_URI } from '../src/server.mjs'
import { createReferenceHost } from './reference-host.mjs'

const enabled = process.env.TYLINA_TEST_CODEX_APP_SERVER === '1'

// AppServer's newline-delimited JSON-RPC transport. Never sends a model turn or
// answers an unsolicited server request; this tests only local MCP operations.
function connectAppServer(child) {
  let sequence = 0
  let failure
  let stopped = false
  const pending = new Map()
  const output = createInterface({ input: child.stdout })
  function fail(error) {
    failure ??= error
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(failure)
    }
    pending.clear()
  }
  child.on('error', fail)
  child.once('exit', (code, signal) => {
    if (!stopped) fail(new Error(`Codex AppServer exited (${code ?? signal})`))
  })
  child.stdin.on('error', fail)
  output.on('line', line => {
    try {
      const message = JSON.parse(line)
      const request = pending.get(message.id)
      if (request && !message.method) {
        pending.delete(message.id)
        clearTimeout(request.timer)
        if (message.error) request.reject(new Error(`${request.method}: ${message.error.message}`))
        else request.resolve(message.result)
      } else if (message.method && message.id !== undefined) {
        // Do not accidentally authorize, sign in, execute a user command, etc.
        fail(new Error(`Unexpected AppServer request: ${message.method}`))
      }
    } catch (error) { fail(error) }
  })
  function send(message) { child.stdin.write(JSON.stringify(message) + '\n') }
  return {
    request(method, params) {
      if (failure) return Promise.reject(failure)
      return new Promise((resolve, reject) => {
        const id = ++sequence
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`Codex AppServer timed out: ${method}`))
        }, 30000)
        pending.set(id, { method, timer, resolve, reject })
        send({ id, method, params })
      })
    },
    initialized() { send({ method: 'initialized' }) },
    async close() {
      stopped = true
      fail(new Error('Codex test session closed'))
      output.close()
      child.stdin.end()
      if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return
      const finished = new Promise(resolve => child.once('close', resolve))
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
      try { await finished } finally { clearTimeout(timer) }
    }
  }
}

test('Codex AppServer RPC + official AppBridge: mount and interact without an account or model', {
  skip: !enabled, timeout: 90000
}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-codex-app-')))
  const fixture = join(root, 'fixture')
  const home = join(root, 'home')
  const codexHome = join(home, '.codex')
  let connection, browser
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
  try {
    await mkdir(fixture)
    await mkdir(codexHome, { recursive: true })
    await writeFile(join(fixture, 'main.typ'), '= Synthetic document\n\nFirst page.\n#pagebreak()\nSecond page.')
    await writeFile(join(codexHome, 'config.toml'), [
      '[mcp_servers.tylina]',
      'command=' + JSON.stringify(process.execPath),
      'args=' + JSON.stringify([cli, '--workspace', fixture, '--main', 'main.typ']),
      'startup_timeout_sec=30',
      'tool_timeout_sec=30',
      ''
    ].join('\n'))
    // A separate HOME and CODEX_HOME, no inherited credentials or user MCP
    // configuration, no global settings modifications, no private workspace.
    const env = Object.fromEntries([
      'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'WINDIR', 'COMSPEC'
    ].flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]]]))
    Object.assign(env, { HOME: home, USERPROFILE: home, CODEX_HOME: codexHome,
      APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
      TMPDIR: root, TEMP: root, TMP: root, TERM: 'dumb' })
    const child = spawn(process.env.TYLINA_CODEX_PATH || 'codex', ['app-server', '--stdio'], {
      cwd: fixture, env, stdio: ['pipe', 'pipe', 'ignore']
    })
    connection = connectAppServer(child)
    const initialize = await connection.request('initialize', {
      clientInfo: { name: 'tylina-synthetic-test', version: '1' },
      capabilities: { experimentalApi: true, extensions: {
        'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] }
      } }
    })
    assert.equal(await realpath(initialize.codexHome), codexHome)
    connection.initialized()
    const started = await connection.request('thread/start', {
      cwd: fixture, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never'
    })
    assert.equal(started.thread.ephemeral, true)
    const threadId = started.thread.id
    const server = 'tylina'
    const inventory = await connection.request('mcpServerStatus/list', { threadId, serverName: server, detail: 'full' })
    const entry = inventory.data.find(item => item.name === server)
    assert.equal(entry.runtimeStatus, 'connected')
    assert.equal(entry.tools.tylina_open_document._meta.ui.resourceUri, VIEW_URI)
    assert.deepEqual(entry.tools.tylina_preview_action._meta.ui.visibility, ['app'])
    assert.ok(entry.resources.some(item => item.uri === VIEW_URI && item.mimeType === 'text/html;profile=mcp-app'))

    const resource = await connection.request('mcpServer/resource/read', { threadId, server, uri: VIEW_URI })
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
    assert.equal(resource.contents[0].text, await readFile(new URL('../dist/view.html', import.meta.url), 'utf8'))
    const invoke = ({ name, arguments: args }) => connection.request('mcpServer/tool/call', {
      threadId, server, tool: name, arguments: args
    })
    const initial = await invoke({ name: 'tylina_open_document', arguments: {} })
    assert.equal(initial.structuredContent.pageCount, 2)
    const host = await createReferenceHost(resource.contents[0].text, initial, invoke)
    browser = host.browser
    const { frame, page, errors } = host
    await frame.locator('#page:not([hidden])').waitFor()
    assert.equal(await frame.locator('#page-label').textContent(), '1 / 2')
    assert.equal(await frame.locator('iframe').count(), 0)
    await frame.getByRole('button', { name: 'Next page' }).click()
    await frame.locator('#page[alt="Rendered page 2"]').waitFor()
    await frame.getByRole('button', { name: 'Use page as context' }).click()
    await frame.getByText('Page selection shared for the next Agent turn.').waitFor()
    const shared = await page.evaluate(() => window.sharedContext)
    assert.match(shared.content[0].text, /"page":2/)
    assert.ok(!JSON.stringify(shared).includes('Synthetic document'))
    await frame.getByRole('button', { name: 'Check', exact: true }).click()
    await frame.getByText('No compiler diagnostics.').waitFor()
    assert.deepEqual(errors, [])
    assert.equal(await readFile(join(fixture, 'main.typ'), 'utf8'), '= Synthetic document\n\nFirst page.\n#pagebreak()\nSecond page.')
  } finally {
    await browser?.close()
    await connection?.close()
    await rm(root, { recursive: true, force: true })
  }
})
