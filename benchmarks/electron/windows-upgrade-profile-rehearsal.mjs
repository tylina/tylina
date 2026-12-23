import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import crossSpawn from 'cross-spawn'
import { connectCdp, delay, evaluateCdp, readCdpTargets, waitForCdpValue } from './cdp-client.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw new Error('Disposable hosted Windows only')
const phase = process.argv[2], executable = process.argv[3]
assert.ok(['old', 'new'].includes(phase) && executable)
const profile = join(process.env.APPDATA, 'Tylina'), root = join(process.env.RUNNER_TEMP, 'tylina-upgrade-workspace')
const documentPath = join(root, 'main.typ'), text = '= Upgrade acceptance\n\nOriginal synthetic document.\n'
const agentConfig = { version: 1, agents: [{ id: 'configured-upgrade-fixture', name: 'Upgrade fixture',
  command: process.execPath, args: [resolve(import.meta.dirname, '../../tests/fixtures/acp-upgrade-persistence.mjs')] }] }
const agentsPath = join(profile, 'v1', 'agents.json')
if (phase === 'old') {
  await mkdir(join(profile, 'v1'), { recursive: true })
  await mkdir(root, { recursive: true })
  await writeFile(documentPath, text)
  await writeFile(agentsPath, JSON.stringify(agentConfig))
} else {
  assert.equal(await readFile(documentPath, 'utf8'), text, 'Installer must not change an existing document')
  assert.deepEqual(JSON.parse(await readFile(agentsPath, 'utf8')), agentConfig, 'Existing Agent configuration preserved')
}
const portServer = createServer()
await new Promise((resolve, reject) => { portServer.once('error', reject); portServer.listen(0, '127.0.0.1', resolve) })
const port = portServer.address().port
await new Promise((resolve, reject) => portServer.close(error => error ? reject(error) : resolve()))
const child = crossSpawn(executable, [documentPath, '--remote-debugging-port=' + port], {
  cwd: root, env: { ...process.env, TYLINA_USER_DATA_DIR: profile, TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
})
let client, log = ''
for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding('utf8')
  stream.on('data', chunk => { log = (log + chunk).slice(-30000) })
}
try {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('App exited before exposing its renderer')
    const targets = await readCdpTargets(port).catch(() => [])
    const target = targets.find(item => item.type === 'page' && item.webSocketDebuggerUrl && !item.url.startsWith('devtools://'))
    if (target) { client = await connectCdp(target.webSocketDebuggerUrl); break }
    await delay(150)
  }
  if (!client) throw new Error('Missing actual app renderer')
  await client.send('Runtime.enable')
  await waitForCdpValue(client, `document.querySelector('[data-testid="tylina-root"]')?.dataset.compileStatus === 'success'`,
    { timeoutMs: 90_000, description: 'actual Typst document compilation' })
  const configured = await evaluateCdp(client, `window.tylina.workspaceAgent.listConfiguredAgents()`)
  assert.ok(configured.some(entry => entry.id === 'configured-upgrade-fixture'))
  if (phase === 'old') {
    await evaluateCdp(client, `(() => {
      localStorage.setItem('tylina.workspaceAgent.preferredAgentId', 'configured-upgrade-fixture')
      localStorage.setItem('tylina.colorTheme', 'dark')
      return true
    })()`)
    // Native old app remains unmodified; seed only its own synthetic test profile through its renderer.
    assert.equal(await evaluateCdp(client, `localStorage.getItem('tylina.colorTheme')`), 'dark')
    await delay(1000)
    console.log('Old release opened fixture and persisted synthetic profile preferences.')
  } else {
    assert.equal(await evaluateCdp(client, `localStorage.getItem('tylina.workspaceAgent.preferredAgentId')`), 'configured-upgrade-fixture')
    assert.equal(await evaluateCdp(client, `localStorage.getItem('tylina.colorTheme')`), 'dark')
    await waitForCdpValue(client, `document.querySelector('[data-testid="tylina-root"]')?.dataset.colorThemePreference === 'dark'`,
      { timeoutMs: 15000, description: 'restored dark preference in new renderer' })
    const live = await evaluateCdp(client, `(() => {
      const input = document.createElement('input'); input.type = 'number'; input.min = '1'; input.value = '0';
      document.body.append(input); try { return input.validationMessage.length > 0 } finally { input.remove() }
    })()`)
    assert.equal(live, true)
  }
  const alreadyOpen = await evaluateCdp(client, `Boolean(document.querySelector('.workspaceAgentDockFrame[data-visible="true"]'))`)
  if (!alreadyOpen) await evaluateCdp(client, `document.querySelector('.agentButton')?.click()`)
  await waitForCdpValue(client, `Boolean(document.querySelector('.workspaceAgentDockFrame[data-status="ready"]')) ||
    Boolean(document.querySelector('[data-agent-id="configured-upgrade-fixture"]'))`, { timeoutMs: 30000, description: 'preserved configured Agent' })
  if (!(await evaluateCdp(client, `Boolean(document.querySelector('.workspaceAgentDockFrame[data-status="ready"]'))`))) {
    await evaluateCdp(client, `document.querySelector('[data-agent-id="configured-upgrade-fixture"]')?.click()`)
  }
  await waitForCdpValue(client, `Boolean(document.querySelector('.workspaceAgentDockFrame[data-status="ready"]'))`,
    { timeoutMs: 30000, description: 'external Agent ready' })
  assert.ok((await evaluateCdp(client, `document.querySelector('.workspaceAgentIdentity')?.textContent`)).includes('Upgrade fixture'))
  if (phase === 'old') {
    await evaluateCdp(client, `(() => {
      const input = document.querySelector('.workspaceAgentComposer textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Saved before upgrade')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await waitForCdpValue(client, `document.querySelector('.workspaceAgentComposer textarea')?.value === 'Saved before upgrade'`,
      { timeoutMs: 10000, description: 'actual old Agent prompt' })
    await evaluateCdp(client, `document.querySelector('.workspaceAgentSend')?.click()`)
    await waitForCdpValue(client, `document.querySelector('.workspaceAgentTranscript')?.textContent.includes('Persisted external Agent fixture answer.') &&
      Boolean(document.querySelector('.workspaceAgentDockFrame[data-status="ready"]'))`,
      { timeoutMs: 60000, description: 'old Agent reply saved' })
    const rows = JSON.parse(await readFile(join(root, '.upgrade-fixture-history.json'), 'utf8'))
    assert.equal(rows.length, 1)
    assert.ok(rows[0].prompt.includes('Saved before upgrade'))
    await delay(1000)
  } else {
    const rows = JSON.parse(await readFile(join(root, '.upgrade-fixture-history.json'), 'utf8'))
    assert.equal(rows.length, 1)
    assert.ok(rows[0].prompt.includes('Saved before upgrade'))
    assert.deepEqual(await evaluateCdp(client, `window.tylina.modelConnectionsBridge.list()`), [])
    await evaluateCdp(client, `document.querySelector('.workspaceAgentHistoryShortcut')?.click()`)
    await waitForCdpValue(client, `Array.from(document.querySelectorAll('.workspaceAgentSessionHistoryRow')).some(row => row.textContent.includes('Saved before upgrade'))`,
      { timeoutMs: 30000, description: 'external Agent old conversation remains listed' })
    await evaluateCdp(client, `Array.from(document.querySelectorAll('.workspaceAgentSessionHistoryRow')).find(row => row.textContent.includes('Saved before upgrade'))?.click()`)
    await waitForCdpValue(client, `document.querySelector('.workspaceAgentTranscript')?.textContent.includes('Persisted external Agent fixture answer.')`,
      { timeoutMs: 30000, description: 'old conversation restored through real history UI' })
    await evaluateCdp(client, `document.querySelector('.workspaceAgentIdentity')?.click()`)
    await waitForCdpValue(client, `Boolean(document.querySelector('.workspaceAgentSessionNew:not(:disabled)'))`,
      { timeoutMs: 10000, description: 'new conversation menu entry' })
    await evaluateCdp(client, `document.querySelector('.workspaceAgentSessionNew')?.click()`)
    await waitForCdpValue(client, `document.querySelector('.workspaceAgentPickerChoice')?.dataset.agentSetup === 'pi' &&
      Boolean(document.querySelector('[data-agent-id="configured-upgrade-fixture"]'))`,
      { timeoutMs: 10000, description: 'built-in Pi is first without API key after upgrade' })
    await evaluateCdp(client, `document.querySelector('[data-agent-setup="pi"]')?.click()`)
    await waitForCdpValue(client, `Boolean(document.querySelector('[data-settings-item="agent-model-connections"]'))`,
      { timeoutMs: 15000, description: 'Pi opens the existing model settings' })
    await evaluateCdp(client, `document.querySelector('.appSettingsClose')?.click()`)
    await waitForCdpValue(client, `document.querySelector('.workspaceAgentTranscript')?.textContent.includes('Persisted external Agent fixture answer.')`,
      { timeoutMs: 15000, description: 'Pi setup did not replace the restored conversation' })
    assert.equal(await evaluateCdp(client, `localStorage.getItem('tylina.workspaceAgent.preferredAgentId')`), 'configured-upgrade-fixture')
    assert.equal(await readFile(documentPath, 'utf8'), text)
    console.log('Exact upgraded app: saved external Agent history restored; explicit default preserved; New Conversation shows Pi first, opens existing Settings, retains external conversation.')
  }

} catch (error) {
  console.error(error.message, log)
  throw error
} finally {
  if (client) { await client.send('Browser.close').catch(() => undefined); client.close() }
  await stopChildProcess(child)
}
