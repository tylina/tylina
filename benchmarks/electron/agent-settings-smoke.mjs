#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  rm,
  writeFile
} from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import crossSpawn from 'cross-spawn'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import {
  connectCdp,
  delay,
  evaluateCdp,
  readCdpTargets,
  waitForCdpValue
} from './cdp-client.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { resolvePackagedRuntime } from './packaged-runtime.mjs'
import { createElectronViteCommand } from './preview-command.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const agentOnly = process.argv.includes('--agent-only')
const packaged = process.argv.includes('--packaged')
  ? resolvePackagedRuntime({ repoRootPath })
  : null
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
const runtimePath = packaged?.executablePath ?? sidecarPath
if (!existsSync(runtimePath)) {
  throw new Error(`Missing ${packaged ? 'packaged application' : 'release sidecar'} at ${runtimePath}`)
}

const fixturePath = resolve(
  repoRootPath,
  'tests/fixtures/acp-resume-agent.mjs'
)
const temporaryRootPath = await mkdtemp(
  join(tmpdir(), 'tylina-agent-settings-smoke-')
)
const userDataPath = join(temporaryRootPath, 'user-data')
const screenshotPath = process.env.TYLINA_AGENT_SETTINGS_SCREENSHOT?.trim() ||
  join(tmpdir(), `tylina-agent-settings-${process.pid}.png`)
await writeConfiguredAgents(userDataPath)
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchElectron({ userDataPath, remoteDebuggingPort })
let client
let targetId
let stage = 'open the editor and Agent settings'
let smokeFailed = false

try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  targetId = target.id
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Page.bringToFront')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 900,
    height: 640,
    deviceScaleFactor: 1,
    mobile: false
  })
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('[data-testid="tylina-root"]'))`,
    { timeoutMs: 60_000, description: 'the Tylina editor window' }
  )
  await evaluateCdp(
    client,
    'window.tylina?.editorSettings.showSettings("agent")'
  )
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.appSettingsWindow'))`,
    { timeoutMs: 5_000, description: 'Settings to open' }
  )
  await waitForCdpValue(
    client,
    `document.querySelector(
      '[data-settings-category="agent"]'
    )?.getAttribute('data-active') === 'true'`,
    { timeoutMs: 3_000, description: 'the direct Agent settings category' }
  )
  const settingsCategories = await evaluateCdp(client, `Array.from(
    document.querySelectorAll('[data-settings-category]'),
    (element) => element.dataset.settingsCategory
  )`)
  for (const required of ['editing', 'preview', 'terminal', 'integrations', 'advanced']) {
    if (!settingsCategories.includes(required)) {
      throw new Error(`Expected the ${required} Settings section`)
    }
  }
  for (const category of agentOnly ? [] : [...settingsCategories.filter((id) => id !== 'agent'), 'agent']) {
    const buttonSelector = JSON.stringify(`[data-settings-category="${category}"]`)
    const headingSelector = JSON.stringify(`#app-settings-category-${category}`)
    stage = `dispatch Settings navigation: ${category}`
    await evaluateCdp(client, `document.querySelector(${buttonSelector})?.click()`)
    stage = `verify visible Settings section after navigation returned: ${category}`
    await waitForCdpValue(
      client,
      `document.querySelector(${buttonSelector})?.dataset.active === 'true' &&
        Boolean(document.querySelector(${headingSelector})?.getClientRects().length)`,
      { timeoutMs: 5_000, description: `the visible ${category} Settings section` }
    )
  }
  stage = 'test the configured Agent connection'
  await waitForCdpValue(
    client,
    `document.querySelectorAll('[data-configured-agent-id]').length === 2`,
    { timeoutMs: 5_000, description: 'configured ACP Agent rows' }
  )
  await evaluateCdp(client, `document.querySelector(
    '[data-test-configured-agent="configured-fixture"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `document.querySelector(
      '.appSettingsAgentConnectionStatus[data-status="success"]'
    )?.textContent?.includes('ACP 1')`,
    { timeoutMs: 10_000, description: 'the real ACP handshake result' }
  )
  await evaluateCdp(client, `document.querySelector(
    '[data-add-configured-agent]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('[data-configured-agent-editor="new"]'))`,
    { timeoutMs: 3_000, description: 'the ACP connection editor' }
  )

  stage = 'check Agent Settings layout and capture screenshot'
  const layout = await evaluateCdp(client, `(() => {
    const windowElement = document.querySelector('.appSettingsWindow')
    const content = document.querySelector('.appSettingsContent')
    const editor = document.querySelector('.appSettingsAgentEditor')
    const rows = [...document.querySelectorAll('.appSettingsAgentChoice')]
    const rect = windowElement?.getBoundingClientRect()
    return {
      viewport: [window.innerWidth, window.innerHeight],
      window: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom
      } : null,
      contentOverflowX: content
        ? content.scrollWidth - content.clientWidth
        : null,
      editorOverflowX: editor
        ? editor.scrollWidth - editor.clientWidth
        : null,
      rowOverflowX: rows.map((row) => row.scrollWidth - row.clientWidth),
      missingVisible: Boolean(document.querySelector(
        '[data-configured-agent-id="configured-missing"][data-unavailable="true"]'
      )),
      testSucceeded: Boolean(document.querySelector(
        '.appSettingsAgentConnectionStatus[data-status="success"]'
      ))
    }
  })()`)
  assertAgentSettingsLayout(layout)
  await captureScreenshot(client, screenshotPath)
  console.log(JSON.stringify({ layout, screenshotPath }, null, 2))
  if (process.argv.includes('--skill-archive')) {
    stage = 'check managed Skill ZIP selection and review'
    await verifySkillArchive(client, temporaryRootPath, child.process.pid)
  }
} catch (error) {
  smokeFailed = true
  const message = error instanceof Error ? error.message : String(error)
  const targetStatus = await readTargetStatus(remoteDebuggingPort, targetId)
  throw new Error(
    `Failed to ${stage}: ${message}\n` +
    `Browser target discovery: ${targetStatus}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`,
    { cause: error }
  )
} finally {
  try {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    await removeTemporaryRoot(temporaryRootPath)
  } catch (cleanupError) {
    if (!smokeFailed) throw cleanupError
    console.error('Additional error while cleaning up the Settings smoke:', cleanupError)
  }
}

// Exercise the ordinary native Windows dialog only on a disposable hosted VM.
async function verifySkillArchive(client, temporaryRootPath, pid) {
  if (!packaged || process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !Number.isInteger(pid)) {
    throw new Error('Native archive dialog acceptance requires an isolated hosted Windows package')
  }
  const archivePath = join(temporaryRootPath, 'lab-policy.zip')
  // Same benign text-only fixture as apps/web/tests/browser/managed-skills.pw.ts.
  await writeFile(archivePath, Buffer.from('UEsDBBQAAAAIAEWmll3aCzT2VwAAAGMAAAAIAAAAU0tJTEwubWQlzDEOgCAMAMCdVzRxrg9gc3fwC4CNaYItKQTD75W4Xw4RnYSbPOQQsWjmNNxJNRmXxioetlLyAKPO9NA5mVpoagMe48ZyQVLpJFPX1eEXugX2EOH4txdQSwMEFAAAAAgARaaWXR1AGk8aAAAAGAAAABQAAAByZWZlcmVuY2VzL3BvbGljeS5tZAstTlUoyUhVKEoty0wtT01RKMjPyUyu1AMAUEsBAhQDFAAAAAgARaaWXdoLNPZXAAAAYwAAAAgAAAAAAAAAAAAAAIABAAAAAFNLSUxMLm1kUEsBAhQDFAAAAAgARaaWXR1AGk8aAAAAGAAAABQAAAAAAAAAAAAAAIABfQAAAHJlZmVyZW5jZXMvcG9saWN5Lm1kUEsFBgAAAAACAAIAeAAAAMkAAAAAAA==', 'base64'))
  const section = '[data-settings-managed-skills]'
  const picker = section + ' input[type=file]'
  const button = section + ' .appSettingsManagedSkillInstall button'
  const review = section + ' .appSettingsSkillReview'
  await evaluateCdp(client, `document.querySelector('[data-settings-category="integrations"]')?.click()`)
  await waitForCdpValue(client, `Boolean(document.querySelector(${JSON.stringify(button)})?.getClientRects().length)`, {
    timeoutMs: 5_000, description: 'the Skill archive button'
  })
  if (await evaluateCdp(client, `Boolean(document.querySelector(${JSON.stringify(picker)}))`)) {
    throw new Error('The file input must not be mounted before choosing an archive')
  }
  const openButton = async () => {
    const point = await evaluateCdp(client, `(() => {
      const element = document.querySelector(${JSON.stringify(button)})
      element.scrollIntoView({ block: 'center' })
      const rect = element.getBoundingClientRect()
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
      if (element.disabled || !element.contains(document.elementFromPoint(x, y))) {
        throw new Error('Skill archive button is disabled or occluded')
      }
      return { x, y }
    })()`)
    await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
    await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  }
  const operateDialog = async (mode) => {
    console.log('Skill archive native dialog: start ' + mode)
    const helper = promisify(execFile)('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-File',
      join(repoRootPath, 'benchmarks/electron/windows-skill-archive-dialog.ps1'),
      '-AppProcessId', String(pid), '-Mode', mode, '-ArchivePath', archivePath
    ], { timeout: 20_000, windowsHide: true })
    // Preserve errors from both the ordinary click and the independent dialog
    // interaction. A modal native dialog can block the click's CDP reply.
    const results = await Promise.allSettled([helper, openButton()])
    if (results[0].status === 'fulfilled') console.log(results[0].value.stdout.trim())
    const failures = results.flatMap((result, index) =>
      result.status === 'rejected' ? [
        (index === 0 ? 'native dialog helper: ' : 'pointer click: ') +
        String(result.reason?.message ?? result.reason)
      ] : [])
    if (failures.length) throw new Error(failures.join('; '))
  }
  await operateDialog('Cancel')
  await waitForCdpValue(client, `!document.querySelector(${JSON.stringify(picker)}) &&
    !document.querySelector(${JSON.stringify(review)}) &&
    Boolean(document.querySelector(${JSON.stringify(button)})?.getClientRects().length) &&
    !document.querySelector(${JSON.stringify(button)})?.disabled`, {
    timeoutMs: 5_000, description: 'cancelled native chooser and unmounted picker'
  })
  console.log('Skill archive native dialog: cancel verified; reopen to select')
  await operateDialog('Select')
  console.log('Skill archive native dialog: selection returned; verify review')
  await waitForCdpValue(client, `(() => {
    const review = document.querySelector(${JSON.stringify(review)})
    return Boolean(review?.getClientRects().length &&
      review.querySelector('pre')?.textContent?.includes('# Lab Policy') &&
      review.textContent?.includes('lab-policy.zip') &&
      !document.querySelector(${JSON.stringify(picker)}))
  })()`, { timeoutMs: 10_000, description: 'the prepared archive review and unmounted picker' })
  await evaluateCdp(client, `document.querySelector(${JSON.stringify(review + ' details summary')})?.click()`)
  await waitForCdpValue(client, `Array.from(document.querySelectorAll(${JSON.stringify(review + ' details[open] code')}))
    .some(node => node.textContent === 'references/policy.md' && node.getClientRects().length > 0)`, {
    timeoutMs: 5_000, description: 'the reviewed archive file list'
  })
  // Deliberately do not install/trust even this synthetic archive.
  await evaluateCdp(client, `document.querySelector(${JSON.stringify(review + ' footer button:first-child')})?.click()`)
  await waitForCdpValue(client, `!document.querySelector(${JSON.stringify(review)}) &&
    !document.querySelector('[data-managed-skill="user/lab-policy"]')`, {
    timeoutMs: 5_000, description: 'dismissed review without installing'
  })
  console.log('Packaged Skill archive: native cancel, reopen, select, review and dismissal passed')
}

// Query the browser's discovery endpoint rather than the potentially stalled renderer.
async function readTargetStatus(port, targetId) {
  try {
    const targets = await readCdpTargets(port)
    if (!targetId) return 'reachable; no editor target selected yet'
    return targets.some((target) => target.id === targetId && target.type === 'page')
      ? 'reachable; original editor target still listed'
      : 'reachable; original editor target no longer listed'
  } catch {
    return 'discovery unavailable'
  }
}

async function writeConfiguredAgents(userDataPath) {
  const filePath = join(userDataPath, 'v1', 'agents.json')
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify({
    version: 1,
    agents: [{
      id: 'configured-fixture',
      name: 'Local ACP Fixture',
      command: process.execPath,
      args: [fixturePath]
    }, {
      id: 'configured-missing',
      name: 'Unavailable Agent',
      command: join(temporaryRootPath, 'missing-agent'),
      args: []
    }]
  }, null, 2)}\n`, 'utf8')
}

function assertAgentSettingsLayout(layout) {
  if (
    !layout.window ||
    layout.window.left < 0 ||
    layout.window.top < 0 ||
    layout.window.right > layout.viewport[0] + 1 ||
    layout.window.bottom > layout.viewport[1] + 1 ||
    layout.contentOverflowX > 1 ||
    layout.editorOverflowX > 1 ||
    layout.rowOverflowX.some((overflow) => overflow > 1) ||
    !layout.missingVisible ||
    !layout.testSucceeded
  ) {
    throw new Error(`Unexpected Agent Settings layout: ${JSON.stringify(layout)}`)
  }
}

async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
}

function launchElectron({ userDataPath, remoteDebuggingPort }) {
  const command = packaged
    ? {
        command: packaged.executablePath,
        args: [`--remote-debugging-port=${remoteDebuggingPort}`]
      }
    : createElectronViteCommand({ mode: 'preview', remoteDebuggingPort })
  const processHandle = crossSpawn(command.command, command.args, {
    cwd: repoRootPath,
    env: {
      ...process.env,
      TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
      ...(packaged ? {} : { TYLINA_TINYMIST_SIDECAR: sidecarPath }),
      TYLINA_USER_DATA_DIR: userDataPath
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let log = ''
  let disposed = false
  for (const stream of [processHandle.stdout, processHandle.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      log = `${log}${chunk}`.slice(-40_000)
    })
  }

  return {
    process: processHandle,
    readLog: () => log.trim(),
    async dispose() {
      if (disposed) return
      disposed = true
      await stopChildProcess(processHandle)
    }
  }
}

async function waitForDevtoolsTarget(port, child) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.process.exitCode !== null || child.process.signalCode !== null) {
      throw new Error('Electron exited before exposing a DevTools target')
    }
    try {
      const targets = await readCdpTargets(port)
      const target = targets.find((candidate) =>
        candidate.type === 'page' &&
        candidate.webSocketDebuggerUrl &&
        !candidate.url.startsWith('devtools://')
      )
      if (target) return target
    } catch {
      // The debugging endpoint is not listening yet.
    }
    await delay(100)
  }
  throw new Error('Timed out waiting for the Electron DevTools target')
}

function reserveLoopbackPort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : null
      server.close((error) => {
        if (error) reject(error)
        else if (!port) reject(new Error('Cannot reserve a loopback port'))
        else resolvePort(port)
      })
    })
  })
}

async function removeTemporaryRoot(path) {
  const expectedPrefix = join(tmpdir(), 'tylina-agent-settings-smoke-')
  if (!path.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke-test path: ${path}`)
  }
  await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
