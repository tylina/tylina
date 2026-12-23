#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import crossSpawn from 'cross-spawn'
import { connectCdp, delay, evaluateCdp, readCdpTargets, waitForCdpValue } from './cdp-client.mjs'
import { resolvePackagedRuntime } from './packaged-runtime.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

if (process.platform !== 'win32' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.env.GITHUB_ACTIONS !== 'true') {
  throw new Error('This installed-app acceptance requires a disposable Windows GitHub runner.')
}
const responses = process.argv.includes('--responses')
const firstPrompt = responses ? 'Read the current document without modifying it.' : 'Change the document title'
const firstAnswer = responses ? 'I read the document.' : 'Document changed and compiled successfully.'
const expectedOperations = responses ? ['read'] : ['read', 'edit', 'validate']
const root = await mkdtemp(join(tmpdir(), 'tylina-installed-pi-'))
const profile = join(root, 'profile'), workspace = join(root, 'workspace'), documentPath = join(workspace, 'main.typ')
await mkdir(workspace, { recursive: true })
await writeFile(documentPath, '= Original fixture\n\nHello from the original workspace.\n')
// Exercise the real first-run picker with an external Agent present, not a
// Settings-only shortcut. This configuration exists solely in the test profile.
await mkdir(join(profile, 'v1'), { recursive: true })
await writeFile(join(profile, 'v1', 'agents.json'), JSON.stringify({ version: 1, agents: [{
  id: 'configured-pi-entry-fixture', name: 'External ACP fixture', command: process.execPath,
  args: [resolve(import.meta.dirname, '../../tests/fixtures/acp-resume-agent.mjs')]
}] }))
const fixtureKey = 'disposable-local-pi-fixture-key'
const requests = [], operations = []
let gatewayAvailable = true, gatewayRequests = 0
const gateway = createServer(async (req, res) => {
  try {
    gatewayRequests++
    if (!gatewayAvailable) { res.writeHead(503).end(); return }
    if (req.headers.authorization !== 'Bearer ' + fixtureKey) { res.writeHead(401).end(); return }
    if (req.url === '/v1/models') {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'fixture-model' }] }))
      return
    }
    assert.equal(req.url, responses ? '/v1/responses' : '/v1/chat/completions')
    assert.equal(req.method, 'POST')
    let raw = ''
    for await (const chunk of req) { raw += chunk; if (raw.length > 2 * 1024 * 1024) throw new Error('Oversized fixture request') }
    const body = JSON.parse(raw)
    assert.equal(body.model, 'fixture-model')
    if (responses) {
      assert.equal(body.store, false)
      assert.ok(Array.isArray(body.input))
      const round = requests.length
      requests.push(body)
      let output
      if (round === 0) {
        assert.ok(body.tools.some(tool => tool.name === 'read'))
        operations.push('read')
        output = [
          { type: 'reasoning', id: 'rs-fixture', summary: [{ type: 'summary_text', text: 'Inspect document.' }], encrypted_content: 'opaque-desktop-fixture' },
          { type: 'function_call', id: 'fc-fixture', call_id: 'call-read', name: 'read', arguments: '{"file_path":"main.typ"}', status: 'completed' }
        ]
      } else {
        assert.ok(body.input.some(item => item.type === 'reasoning' && item.id === 'rs-fixture' && item.encrypted_content === 'opaque-desktop-fixture'), 'Opaque continuation must survive native Pi history')
        assert.ok(body.input.some(item => item.type === 'function_call' && item.call_id === 'call-read' && item.name === 'read'))
        const receipt = body.input.find(item => item.type === 'function_call_output' && item.call_id === 'call-read')
        assert.ok(receipt && JSON.stringify(receipt.output).includes('Original fixture'), 'Read receipt must contain the actual synthetic document')
        assert.ok(round <= 2, 'Unexpected additional Responses call')
        output = [{ type: 'message', id: `msg-${round}`, role: 'assistant', status: 'completed',
          content: [{ type: 'output_text', text: round === 1 ? firstAnswer : 'Restored conversation continued.', annotations: [] }] }]
      }
      res.setHeader('Content-Type', 'text/event-stream')
      res.end('data: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed', output,
        usage: { input_tokens: 20, output_tokens: 8, total_tokens: 28 } } }) + '\n\n')
      return
    }
    requests.push(body.messages)
    const toolResults = body.messages.filter(message => message.role === 'tool')
    const has = id => toolResults.some(message => message.tool_call_id === id)
    const userText = body.messages.filter(message => message.role === 'user').map(message => JSON.stringify(message.content)).join(' ')
    let delta, finish = 'tool_calls'
    const call = (id, name, args) => ({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
    if (userText.includes('Continue restored conversation')) {
      assert.ok(has('fixture-validate'), 'Restored conversation must retain validated tool history')
      delta = { content: 'Restored conversation continued.' }; finish = 'stop'
    } else if (!has('fixture-read')) {
      assert.ok(body.tools.some(tool => tool.function.name === 'read'))
      operations.push('read'); delta = call('fixture-read', 'read', { file_path: 'main.typ' })
    } else if (!has('fixture-edit')) {
      assert.ok(toolResults.find(message => message.tool_call_id === 'fixture-read').content.includes('Original fixture'))
      operations.push('edit')
      delta = call('fixture-edit', 'edit', { file_path: 'main.typ', old_string: 'Original fixture', new_string: 'Built-in Pi fixture' })
    } else if (!has('fixture-validate')) {
      assert.ok(toolResults.find(message => message.tool_call_id === 'fixture-edit').content.includes('Edited main.typ'))
      operations.push('validate')
      delta = call('fixture-validate', 'tylina', { command: 'document.validate' })
    } else {
      const receipt = toolResults.find(message => message.tool_call_id === 'fixture-validate')
      assert.ok(receipt.content.length > 0)
      delta = { content: 'Document changed and compiled successfully.' }; finish = 'stop'
    }
    res.setHeader('Content-Type', 'text/event-stream')
    res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n')
    res.write('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 } }) + '\n\n')
    res.end('data: [DONE]\n\n')
  } catch (error) {
    console.error('Fixture rejected request:', error.message)
    res.writeHead(500).end()
  }
})
await new Promise((resolve, reject) => { gateway.once('error', reject); gateway.listen(0, '127.0.0.1', resolve) })
const baseUrl = 'http://127.0.0.1:' + gateway.address().port + '/v1/'
const packaged = resolvePackagedRuntime({ repoRootPath: resolve(import.meta.dirname, '../..') })
let child, client, log = ''
async function reservePort() {
  const server = createNetServer()
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const port = server.address().port
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  return port
}
async function launch() {
  const port = await reservePort()
  child = crossSpawn(packaged.executablePath, [documentPath, '--remote-debugging-port=' + port], {
    cwd: workspace, env: { ...process.env, TYLINA_USER_DATA_DIR: profile, TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  })
  log = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', chunk => { log = (log + chunk).slice(-30000) })
  }
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Tylina exited during startup')
    const targets = await readCdpTargets(port).catch(() => [])
    const target = targets.find(item => item.type === 'page' && item.webSocketDebuggerUrl && !item.url.startsWith('devtools://'))
    if (target) { client = await connectCdp(target.webSocketDebuggerUrl); break }
    await delay(150)
  }
  if (!client) throw new Error('Missing renderer')
  await client.send('Runtime.enable'); await client.send('Page.enable')
  await waitForCdpValue(client, `document.querySelector('[data-testid="tylina-root"]')?.dataset.compileStatus === 'success'`,
    { timeoutMs: 90_000, description: 'real Typst compilation on opening the fixture' })
}
async function stop() {
  if (client) {
    // Give Electron a normal shutdown so Chromium can flush its Local State
    // (including the OS-encrypted key backing safeStorage) before process exit.
    await client.send('Browser.close').catch(() => undefined)
    await client.close(); client = null
  }
  if (child) { await stopChildProcess(child); child = null }
}
const wait = (expression, description, timeoutMs = 20_000) => waitForCdpValue(client, expression, { description, timeoutMs })
const click = selector => evaluateCdp(client, `document.querySelector(${JSON.stringify(selector)})?.click()`)
async function fill(selector, value) {
  await evaluateCdp(client, `(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) throw new Error('Missing input')
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype :
      element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)})
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles:true }))
  })()`)
}
async function openAgent() {
  const open = await evaluateCdp(client, `Boolean(document.querySelector('.workspaceAgentDockFrame[data-visible="true"]'))`)
  if (!open) await click('.agentButton')
  await wait(`Boolean(document.querySelector('.workspaceAgentDockFrame[data-visible="true"]'))`, 'existing Agent dock')
  // The default Agent may finish connecting between polls and close its picker.
  // Check readiness and choose the current visible picker atomically.
  await wait(`(() => {
    const dock = document.querySelector('.workspaceAgentDockFrame');
    const identity = document.querySelector('.workspaceAgentIdentity');
    if (dock?.dataset.status === 'ready' && identity?.textContent.includes('Pi fixture')) return true;
    const choice = Array.from(document.querySelectorAll('.workspaceAgentPickerChoice:not(:disabled)')).find(button => button.textContent.includes('Pi fixture'));
    if (choice) choice.click();
    else if (!document.querySelector('.workspaceAgentPickerChoice') && !identity?.textContent.includes('Pi fixture')) {
      document.querySelector('.workspaceAgentNoConversation button:not(:disabled)')?.click();
    }
    return false;
  })()`, 'built-in Pi ready, or normal Agent picker selects Pi', 30_000)
}
async function sendPrompt(text, expected) {
  await fill('.workspaceAgentComposer textarea', text)
  await wait(`document.querySelector('.workspaceAgentComposer textarea')?.value === ${JSON.stringify(text)}`, 'typed actual Agent prompt')
  await click('.workspaceAgentSend')
  await wait(`document.querySelector('.workspaceAgentTranscript')?.textContent.includes(${JSON.stringify(expected)}) &&
    Boolean(document.querySelector('.workspaceAgentDockFrame[data-status="ready"]'))`, 'rendered and settled model response', 90_000)
}

try {
  await launch()
  // The user must discover Pi even before there is an API connection.
  assert.deepEqual(await evaluateCdp(client, `window.tylina.modelConnectionsBridge.list()`), [])
  await click('.agentButton')
  await wait(`document.querySelector('.workspaceAgentPickerChoice')?.dataset.agentSetup === 'pi' &&
    Boolean(document.querySelector('[data-agent-id="configured-pi-entry-fixture"]'))`, 'Pi setup first in actual Agent picker, before external Agent')
  await click('[data-agent-setup="pi"]')
  await wait(`Boolean(document.querySelector('[data-settings-item="agent-model-connections"]'))`, 'existing Settings with native model connections')
  await click('[data-settings-item="agent-model-connections"] header button')
  await wait(`Boolean(document.querySelector('.modelConnectionForm'))`, 'same model settings form as Web')
  await fill('.modelConnectionForm input[maxlength="80"]', 'Pi fixture')
  await fill('.modelConnectionForm input[type="url"]', baseUrl)
  await fill('.modelConnectionForm input[type="password"]', fixtureKey)
  await fill('.modelConnectionForm select:has(option[value="responses"])', responses ? 'responses' : 'chat-completions')
  await fill('.modelConnectionForm select:has(option[value="device"])', 'device')
  await click('.modelConnectionModel button')
  await wait(`Array.from(document.querySelectorAll('.modelConnectionModel select option')).some(option => option.value === 'fixture-model')`, 'model discovery via actual API')
  await fill('.modelConnectionModel select', 'fixture-model')
  await click('.modelConnectionForm button[type="submit"]')
  await wait(`Boolean(document.querySelector('.modelConnectionRow')) && !document.querySelector('.modelConnectionForm')`, 'saved model connection')
  const rows = await evaluateCdp(client, `window.tylina.modelConnectionsBridge.list()`)
  assert.equal(rows.length, 1); assert.equal(rows[0].hasKey, true); assert.equal(rows[0].keyStorage, 'device')
  assert.equal(rows[0].apiProtocol, responses ? 'responses' : 'chat-completions')
  assert.ok(!Object.hasOwn(rows[0], 'apiKey') && !Object.hasOwn(rows[0], 'encryptedCredential'))
  const metadata = await readFile(join(profile, 'v1', 'model-connections.json'), 'utf8')
  assert.ok(!metadata.includes(fixtureKey) && metadata.includes('encryptedCredential'))
  await click('.modelConnectionRow input[type="radio"]')
  await click('.appSettingsClose')
  await openAgent()
  await sendPrompt(firstPrompt, firstAnswer)
  assert.deepEqual(operations, expectedOperations)
  if (responses) {
    assert.equal(requests.length, 2)
    assert.equal(await readFile(documentPath, 'utf8'), '= Original fixture\n\nHello from the original workspace.\n')
    assert.equal(await evaluateCdp(client, `document.querySelector('.workspaceAgentTranscript')?.textContent.includes('opaque-desktop-fixture')`), false)
  } else {
    assert.match(await readFile(documentPath, 'utf8'), /Built-in Pi fixture/)
    assert.doesNotMatch(await readFile(documentPath, 'utf8'), /Original fixture/)
  }
  await wait(`document.querySelector('[data-testid="tylina-root"]')?.dataset.compileStatus === 'success'`, 'real edited document compiles')
  await stop()

  gatewayAvailable = false
  const beforeOffline = gatewayRequests
  await launch()
  const persisted = await evaluateCdp(client, `window.tylina.modelConnectionsBridge.list()`)
  assert.equal(persisted[0].id, rows[0].id)
  const reopenedMetadata = JSON.parse(await readFile(join(profile, 'v1', 'model-connections.json'), 'utf8'))
  assert.equal(persisted[0].hasKey, true,
    'Device key must survive normal app shutdown/restart; encrypted metadata present: ' +
    Boolean(reopenedMetadata.connections[0].encryptedCredential))
  assert.equal(persisted[0].apiProtocol, rows[0].apiProtocol)
  await openAgent()
  await click('.workspaceAgentIdentity')
  await wait(`Boolean(document.querySelector('.workspaceAgentSessionHistoryOpenButton'))`, 'conversation history entry')
  await click('.workspaceAgentSessionHistoryOpenButton')
  await wait(`Array.from(document.querySelectorAll('.workspaceAgentSessionHistoryRow')).some(row => row.textContent.includes(${JSON.stringify(firstPrompt)}))`, 'prior native Pi conversation')
  await evaluateCdp(client, `Array.from(document.querySelectorAll('.workspaceAgentSessionHistoryRow')).find(row => row.textContent.includes(${JSON.stringify(firstPrompt)}))?.click()`)
  await wait(`document.querySelector('.workspaceAgentTranscript')?.textContent.includes(${JSON.stringify(firstAnswer)})`, 'restored prior transcript')
  assert.equal(gatewayRequests, beforeOffline, 'Opening and restoring local history must not contact the model API')
  gatewayAvailable = true
  await sendPrompt('Continue restored conversation', 'Restored conversation continued.')
  assert.deepEqual(operations, expectedOperations, 'Restoration must not replay tools')
  if (responses) {
    assert.equal(requests.length, 3)
    assert.equal(await readFile(documentPath, 'utf8'), '= Original fixture\n\nHello from the original workspace.\n')
    assert.equal(await evaluateCdp(client, `document.querySelector('.workspaceAgentTranscript')?.textContent.includes('opaque-desktop-fixture')`), false)
  } else {
    assert.match(await readFile(documentPath, 'utf8'), /Built-in Pi fixture/)
  }
  // Remove only the disposable fixture credential and restart with no key.
  await evaluateCdp(client, `window.tylina.modelConnectionsBridge.forgetKey(${JSON.stringify(rows[0].id)})`)
  await stop()
  gatewayAvailable = false
  const beforeKeyless = gatewayRequests
  await launch()
  const keyless = await evaluateCdp(client, `window.tylina.modelConnectionsBridge.list()`)
  assert.equal(keyless[0].hasKey, false)
  await openAgent()
  await click('.workspaceAgentIdentity')
  await wait(`Boolean(document.querySelector('.workspaceAgentSessionHistoryOpenButton'))`, 'history entry without API key')
  await click('.workspaceAgentSessionHistoryOpenButton')
  await wait(`Array.from(document.querySelectorAll('.workspaceAgentSessionHistoryRow')).some(row => row.textContent.includes(${JSON.stringify(firstPrompt)}))`, 'history without API key')
  await evaluateCdp(client, `Array.from(document.querySelectorAll('.workspaceAgentSessionHistoryRow')).find(row => row.textContent.includes(${JSON.stringify(firstPrompt)}))?.click()`)
  await wait(`document.querySelector('.workspaceAgentTranscript')?.textContent.includes('Restored conversation continued.')`, 'prior history without API key')
  assert.equal(gatewayRequests, beforeKeyless)
  assert.deepEqual(operations, expectedOperations)
  if (responses) {
    assert.equal(requests.length, 3)
    assert.equal(await readFile(documentPath, 'utf8'), '= Original fixture\n\nHello from the original workspace.\n')
    console.log('Installed built-in Pi Responses: native API selector, exact endpoint, read receipt, opaque continuation after restart, unmodified document and offline/keyless history passed.')
  } else console.log('Installed built-in Pi: BYOK settings, encrypted key, real read/edit/validation, persisted document, offline and keyless conversation restoration passed.')
} catch (error) {
  console.error('Packaged built-in Pi acceptance failed:', error.message, '\n', log)
  if (client) console.error('Disposable UI state:', await evaluateCdp(client, `JSON.stringify({
    dock: document.querySelector('.workspaceAgentDockFrame')?.dataset.status,
    identity: document.querySelector('.workspaceAgentIdentity')?.textContent,
    transcript: document.querySelector('.workspaceAgentTranscript')?.textContent?.slice(0, 3000),
    choices: Array.from(document.querySelectorAll('.workspaceAgentPickerChoice')).map(button => ({name:button.textContent, disabled:button.disabled}))
  })`).catch(() => '(unavailable)'), 'gatewayRequests:', gatewayRequests)
  throw error
} finally {
  await stop().catch(() => undefined)
  await new Promise(resolve => gateway.close(resolve))
  const absolute = await realpath(root).catch(() => '')
  const temp = await realpath(tmpdir())
  if (absolute.toLowerCase().startsWith((temp + sep + 'tylina-installed-pi-').toLowerCase())) {
    await rm(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
