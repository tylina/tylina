import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

export async function openIsolatedAppServer(root, fixture, args, { projectScoped = false } = {}) {
  const home = join(root, 'home')
  const codexHome = join(home, '.codex')
  let connection
  try {
    await mkdir(codexHome, { recursive: true })
    const mcpConfig = [
      '[mcp_servers.tylina]',
      'command=' + JSON.stringify(process.execPath),
      'args=' + JSON.stringify(args),
      'startup_timeout_sec=30',
      'tool_timeout_sec=30',
      ''
    ].join('\n')
    if (projectScoped) {
      assert.equal(await realpath(fixture), join(await realpath(root), 'empty'))
      const dot = join(fixture, '.codex')
      await mkdir(dot)
      const [, connectionFlag, grant, pilotFlag, file] = args
      assert.equal(connectionFlag, '--connection')
      assert.equal(pilotFlag, '--editor-pilot')
      const helper = fileURLToPath(new URL('../experimental/print-codex-config.mjs', import.meta.url))
      const projectConfig = execFileSync(process.execPath, [helper, grant, file], { encoding: 'utf8' })
      await writeFile(join(dot, 'config.toml'), projectConfig)
      // Trust only the brand-new disposable project in the isolated Codex home.
      await writeFile(join(codexHome, 'config.toml'),
        '[projects.' + JSON.stringify(fixture) + ']\ntrust_level="trusted"\n')
    } else {
      await writeFile(join(codexHome, 'config.toml'), mcpConfig)
    }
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
    return { connection, threadId: started.thread.id }
  } catch (error) {
    await connection?.close()
    throw error
  }
}
