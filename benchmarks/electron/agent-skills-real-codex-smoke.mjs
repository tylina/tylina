#!/usr/bin/env node
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  writeFile
} from 'node:fs/promises'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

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
import { selectRealCodexSkillCases } from './agent-skills-real-codex-cases.mjs'
import {
  assertRealCodexSkillCase,
  readCompletedToolCalls,
  readLatestUsage,
  readStructuredToolResult,
  snapshotTypstWorkspace,
  summarizeWorkspaceSnapshot,
  unique
} from './agent-skills-real-codex-evidence.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const requireFromDesktop = createRequire(
  resolve(repoRootPath, 'apps/desktop/package.json')
)
const electronExecutablePath = requireFromDesktop('electron')
const options = readOptions(process.argv.slice(2))
const cases = process.env.TYLINA_AGENT_CURRENT_DOCUMENT === '1' ? [{
  id: 'build-diagram', source: '= Existing notes\n\nThe process is Draft → Review → Publish.\n',
  target: 'document', mutation: 'required', prompt: '随便加一个简单的示意图。',
  expectSource: ['Existing notes', 'Draft', 'Review', 'Publish'], requireRender: true, retainMain: true
}] : selectRealCodexSkillCases(options.skillIds)
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}
const outputRootPath = options.outputRootPath || await mkdtemp(
  join(tmpdir(), 'tylina-real-codex-skills-')
)
await mkdir(outputRootPath, { recursive: true })

console.log(`REAL_SKILLS_AUDIT_ROOT ${outputRootPath}`)
console.log(`REAL_SKILLS_CASES ${cases.map((item) => item.id).join(',')}`)

const results = []
for (const [index, testCase] of cases.entries()) {
  console.log(`CASE_START ${index + 1}/${cases.length} ${testCase.id}`)
  const startedAt = Date.now()
  let result
  try {
    result = await runCase(testCase, index)
    console.log(
      `CASE_PASS ${testCase.id} ${Date.now() - startedAt}ms ` +
      `tools=${result.toolNames.length} main=${result.mainFile}`
    )
  } catch (error) {
    result = {
      id: testCase.id,
      status: 'failed',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.stack ?? error.message : String(error)
    }
    console.error(`CASE_FAIL ${testCase.id}\n${result.error}`)
  }
  results.push(result)
  await writeJson(join(outputRootPath, 'summary.json'), {
    generatedAt: new Date().toISOString(),
    sidecarPath,
    results
  })
  if (result.status === 'failed' && options.failFast) break
}

const failed = results.filter((item) => item.status === 'failed')
console.log(
  `REAL_SKILLS_RESULT passed=${results.length - failed.length} ` +
  `failed=${failed.length} root=${outputRootPath}`
)
if (failed.length > 0) process.exitCode = 1

async function runCase(testCase, index) {
  const caseRootPath = join(
    outputRootPath,
    `${String(index + 1).padStart(2, '0')}-${testCase.id}`
  )
  const workspacePath = join(caseRootPath, 'workspace')
  const userDataPath = join(caseRootPath, 'user-data')
  const evidencePath = join(caseRootPath, 'evidence')
  const mainFilePath = join(workspacePath, 'main.typ')
  await mkdir(workspacePath, { recursive: true })
  await mkdir(evidencePath, { recursive: true })
  await writeFile(mainFilePath, testCase.source, 'utf8')
  const beforeWorkspace = await snapshotTypstWorkspace(workspacePath)
  const remoteDebuggingPort = await reserveLoopbackPort()
  const electron = launchAuditElectron({
    sidecarPath,
    mainFilePath,
    userDataPath,
    remoteDebuggingPort
  })
  let client
  try {
    const target = await waitForDevtoolsTarget(remoteDebuggingPort, electron)
    client = await connectCdp(target.webSocketDebuggerUrl)
    await client.send('Runtime.enable')
    await client.send('Page.enable')
    await client.send('Page.bringToFront')
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false
    })
    await waitForInitialDocument(client, testCase)
    await installEventRecorder(client)
    await openRealCodexAgent(client)
    const profile = await configureAgentProfile(client)
    console.log(
      `CASE_PROFILE ${testCase.id} model=${profile.model.name} ` +
      `effort=${profile.effort.name}`
    )
    await selectSkillAndSubmit(client, testCase)
    const completion = await waitForCompletion({
      client,
      electron,
      testCase,
      timeoutMs: options.timeoutMs
    })
    await waitForFinalCompile(client)
    await delay(500)

    const screenshotPath = join(evidencePath, 'final.png')
    await captureScreenshot(client, screenshotPath)
    const ui = await readUiEvidence(client)
    const events = await readRecordedEvents(client)
    const afterWorkspace = await snapshotTypstWorkspace(workspacePath)
    const activeMainFilePath = await resolveActiveMainFilePath({
      client,
      workspacePath,
      fallbackPath: mainFilePath,
      events
    })
    const activeMainFile = relative(workspacePath, activeMainFilePath)
    const activeSource = await readFile(activeMainFilePath, 'utf8')
    const response = events
      .filter((event) => event.type === 'message-chunk' && event.role === 'agent')
      .map((event) => event.text)
      .join('')
    const toolNames = unique(readCompletedToolCalls(events).map(call => call.title))
    const result = {
      id: testCase.id,
      status: 'passed',
      durationMs: completion.durationMs,
      mainFile: activeMainFile,
      compileStatus: ui.compileStatus,
      toolNames,
      eventCount: events.length,
      usage: readLatestUsage(events),
      profile,
      workspaceBefore: summarizeWorkspaceSnapshot(beforeWorkspace),
      workspaceAfter: summarizeWorkspaceSnapshot(afterWorkspace),
      responseCharacters: response.length,
      screenshot: relative(caseRootPath, screenshotPath)
    }
    assertRealCodexSkillCase({
      testCase,
      beforeWorkspace,
      afterWorkspace,
      activeMainFile,
      response,
      toolNames,
      events,
      ui
    })
    await Promise.all([
      writeJson(join(evidencePath, 'events.json'), events),
      writeJson(join(evidencePath, 'ui.json'), ui),
      writeJson(join(evidencePath, 'result.json'), result),
      writeFile(join(evidencePath, 'active-main.typ'), activeSource, 'utf8'),
      writeFile(join(evidencePath, 'agent-response.txt'), response, 'utf8'),
      writeFile(join(evidencePath, 'electron.log'), electron.readLog(), 'utf8')
    ])
    return result
  } catch (error) {
    const diagnostic = client
      ? await readFailureDiagnostic(client).catch(() => null)
      : null
    const failureEvents = client
      ? await readRecordedEvents(client).catch(() => [])
      : []
    const failureUi = client
      ? await readUiEvidence(client).catch(() => null)
      : null
    await Promise.all([
      writeJson(join(evidencePath, 'failure.json'), {
        error: error instanceof Error ? error.stack ?? error.message : String(error),
        diagnostic
      }),
      writeJson(join(evidencePath, 'events.json'), failureEvents),
      writeJson(join(evidencePath, 'ui.json'), failureUi),
      writeFile(join(evidencePath, 'electron.log'), electron.readLog(), 'utf8'),
      ...(client ? [captureScreenshot(client, join(evidencePath, 'failure.png'))
        .catch(() => undefined)] : [])
    ])
    throw new Error([
      error instanceof Error ? error.message : String(error),
      `Diagnostic: ${formatFailureDiagnostic(diagnostic)}`,
      `Electron output:\n${formatElectronFailureOutput(electron.readLog())}`
    ].join('\n'))
  } finally {
    if (client) {
      await client.send('Page.close').catch(() => undefined)
      await delay(250)
      client.close()
    }
    await electron.dispose()
  }
}

function formatFailureDiagnostic(diagnostic) {
  if (!diagnostic) return 'unavailable'
  const transcript = typeof diagnostic.transcript === 'string'
    ? diagnostic.transcript.slice(-2_000)
    : diagnostic.transcript
  return JSON.stringify({
    rootStatus: diagnostic.rootStatus,
    frameStatus: diagnostic.frameStatus,
    transcript
  })
}

async function waitForInitialDocument(client, testCase) {
  const expected = testCase.initialCompile === 'error' ? 'error' : 'success'
  await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      const status = root?.dataset.compileStatus ?? ''
      if (${JSON.stringify(expected)} === 'error') {
        return status === 'failed' || status === 'first-render-failed'
      }
      return status === 'success'
    })()`,
    {
      timeoutMs: 90_000,
      description: `${testCase.id} initial ${expected} compile state`
    }
  )
}

async function installEventRecorder(client) {
  await waitForCdpValue(
    client,
    'Boolean(window.tylina?.workspaceAgent?.onEvent)',
    { timeoutMs: 20_000, description: 'the real Tylina Agent API' }
  )
  await evaluateCdp(client, `(() => {
    window.__tylinaRealSkillAudit?.dispose?.()
    const state = { events: [], dispose: null }
    state.dispose = window.tylina.workspaceAgent.onEvent((event) => {
      state.events.push(structuredClone(event))
    })
    window.__tylinaRealSkillAudit = state
  })()`)
}

async function openRealCodexAgent(client) {
  await evaluateCdp(client, `(() => {
    localStorage.setItem('tylina.workspaceAgent.preferredAgentId', 'bundled-codex')
    window.dispatchEvent(new Event('tylina:workspace-agent:preferred-agent-change'))
    const button = document.querySelector('.agentButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Tylina Agent titlebar button')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const frame = document.querySelector('.workspaceAgentDockFrame')
      const prompt = frame?.querySelector('.workspaceAgentComposer textarea')
      return Boolean(
        frame?.dataset.visible === 'true' &&
        frame.dataset.status === 'ready' &&
        prompt instanceof HTMLTextAreaElement &&
        !prompt.disabled
      )
    })()`,
    { timeoutMs: 45_000, description: 'the ready system Codex session' }
  )
}

async function configureAgentProfile(client) {
  await waitForCdpValue(
    client,
    'Boolean(document.querySelector(".workspaceAgentSessionConfigSummary"))',
    { timeoutMs: 15_000, description: 'Codex session configuration' }
  )
  await evaluateCdp(client, `document.querySelector(
    '.workspaceAgentSessionConfigSummary'
  )?.click()`)
  await waitForCdpValue(
    client,
    'Boolean(document.querySelector(".workspaceAgentSessionConfigPopover"))',
    { timeoutMs: 3_000, description: 'Codex session configuration popover' }
  )
  const available = await readAgentProfileOptions(client)
  const model = findProfileOption(available, (option) =>
    `${option.value} ${option.name}`.toLocaleLowerCase().includes('luna')
  )
  if (!model) {
    throw new Error(
      `Codex did not expose a luna model. Available configuration: ` +
      JSON.stringify(available)
    )
  }
  await selectAgentConfigValue(client, model.selectLabel, model.value)
  const refreshed = await readAgentProfileOptions(client)
  const effort = findProfileOption(refreshed, (option) =>
    option.value.toLocaleLowerCase() === 'medium' ||
    option.name.toLocaleLowerCase() === 'medium'
  )
  if (!effort) {
    throw new Error(
      `Codex did not expose medium reasoning for luna. Available configuration: ` +
      JSON.stringify(refreshed)
    )
  }
  await selectAgentConfigValue(client, effort.selectLabel, effort.value)
  const selected = await evaluateCdp(client, `(() => {
    const controls = [...document.querySelectorAll(
      '.workspaceAgentSessionConfigItem select'
    )]
    return controls.map((select) => ({
      label: select.getAttribute('aria-label') ?? '',
      value: select.value,
      name: select.selectedOptions[0]?.textContent?.trim() ?? select.value
    }))
  })()`)
  const selectedModel = selected.find((item) =>
    `${item.value} ${item.name}`.toLocaleLowerCase().includes('luna')
  )
  const selectedEffort = selected.find((item) =>
    item.value.toLocaleLowerCase() === 'medium' ||
    item.name.toLocaleLowerCase() === 'medium'
  )
  if (
    !selectedModel ||
    !selectedEffort ||
    `${selectedModel.value} ${selectedModel.name}`.toLocaleLowerCase().includes('sol')
  ) {
    throw new Error(`Codex profile did not settle on luna medium: ${JSON.stringify(selected)}`)
  }
  return { model: selectedModel, effort: selectedEffort }
}

async function readAgentProfileOptions(client) {
  return evaluateCdp(client, `(() => [...document.querySelectorAll(
    '.workspaceAgentSessionConfigItem select'
  )].map((select) => ({
    selectLabel: select.getAttribute('aria-label') ?? '',
    currentValue: select.value,
    options: [...select.options].map((option) => ({
      value: option.value,
      name: option.textContent?.trim() ?? option.value
    }))
  })))()`)
}

function findProfileOption(controls, predicate) {
  for (const control of controls) {
    const option = control.options.find(predicate)
    if (option) return { ...option, selectLabel: control.selectLabel }
  }
  return null
}

async function selectAgentConfigValue(client, selectLabel, value) {
  await evaluateCdp(client, `(() => {
    const select = [...document.querySelectorAll(
      '.workspaceAgentSessionConfigItem select'
    )].find((candidate) =>
      candidate.getAttribute('aria-label') === ${JSON.stringify(selectLabel)}
    )
    if (!(select instanceof HTMLSelectElement)) {
      throw new Error('Missing Codex configuration select')
    }
    if (select.value === ${JSON.stringify(value)}) return
    select.value = ${JSON.stringify(value)}
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const select = [...document.querySelectorAll(
        '.workspaceAgentSessionConfigItem select'
      )].find((candidate) =>
        candidate.getAttribute('aria-label') === ${JSON.stringify(selectLabel)}
      )
      return Boolean(
        select?.value === ${JSON.stringify(value)} &&
        !document.querySelector('.workspaceAgentSessionConfigItem[data-pending="true"]')
      )
    })()`,
    { timeoutMs: 15_000, description: `${selectLabel} = ${value}` }
  )
}

async function selectSkillAndSubmit(client, testCase) {
  await evaluateCdp(client, `(() => {
    const trigger = document.querySelector('[data-agent-skill-trigger]')
    if (!(trigger instanceof HTMLButtonElement)) {
      throw new Error('Missing Agent Skill trigger')
    }
    trigger.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '[data-agent-skill-id=${JSON.stringify(testCase.id)}]'
    ))`,
    { timeoutMs: 5_000, description: `${testCase.id} in the Skill picker` }
  )
  await evaluateCdp(client, `(() => {
    const skill = document.querySelector(
      '[data-agent-skill-id=${JSON.stringify(testCase.id)}]'
    )
    if (!(skill instanceof HTMLButtonElement)) {
      throw new Error('Missing requested Agent Skill')
    }
    skill.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const prompt = document.querySelector('.workspaceAgentComposer textarea')
      const selected = document.querySelector(
        '[data-agent-selected-skill=${JSON.stringify(testCase.id)}]'
      )
      return Boolean(
        selected &&
        prompt instanceof HTMLTextAreaElement &&
        prompt.value.trim().length > 0 &&
        !prompt.disabled
      )
    })()`,
    { timeoutMs: 5_000, description: `${testCase.id} stable Skill draft` }
  )
  await evaluateCdp(client, `(() => {
    const prompt = document.querySelector('.workspaceAgentComposer textarea')
    if (!(prompt instanceof HTMLTextAreaElement)) {
      throw new Error('Missing Agent prompt textarea')
    }
    prompt.focus()
    prompt.select()
  })()`)
  await client.send('Input.insertText', { text: testCase.prompt })
  await waitForCdpValue(
    client,
    `(() => {
      const prompt = document.querySelector('.workspaceAgentComposer textarea')
      const selected = document.querySelector(
        '[data-agent-selected-skill=${JSON.stringify(testCase.id)}]'
      )
      return prompt?.value === ${JSON.stringify(testCase.prompt)} && Boolean(selected)
    })()`,
    { timeoutMs: 5_000, description: `${testCase.id} prompt and Skill context` }
  )
  await evaluateCdp(client, `(() => {
    const send = document.querySelector('.workspaceAgentSend')
    if (!(send instanceof HTMLButtonElement) || send.disabled) {
      throw new Error('Agent send button is unavailable')
    }
    send.click()
  })()`)
}

async function waitForCompletion({ client, electron, testCase, timeoutMs }) {
  const startedAt = Date.now()
  let lastReportedToolCount = 0
  let observedRunning = false
  while (Date.now() - startedAt < timeoutMs) {
    if (
      electron.process.exitCode !== null ||
      electron.process.signalCode !== null
    ) {
      throw new Error('Electron exited while the real Codex Skill was running')
    }
    const snapshot = await evaluateCdp(client, `(() => {
      const state = window.__tylinaRealSkillAudit
      const events = state?.events ?? []
      const states = events.filter((event) => event.type === 'session-state')
      const tools = events.filter((event) => event.type === 'tool-call')
      const userMessages = events.filter((event) => event.type === 'user-message')
      const latest = states.at(-1) ?? null
      const allow = document.querySelector(
        '.workspaceAgentPermissionActions button[data-kind="allow_once"]'
      ) ?? document.querySelector(
        '.workspaceAgentPermissionActions button[data-kind^="allow"]'
      )
      if (allow instanceof HTMLButtonElement) allow.click()
      return {
        latest,
        toolCount: tools.length,
        latestTool: tools.at(-1)?.title ?? null,
        userSkill: userMessages.at(-1)?.skill?.id ?? null,
        frameStatus: document.querySelector('.workspaceAgentDockFrame')
          ?.getAttribute('data-status') ?? null,
        unresolvedPermission: Boolean(allow)
      }
    })()`)
    if (snapshot.latest?.status === 'running') observedRunning = true
    if (snapshot.toolCount > lastReportedToolCount) {
      lastReportedToolCount = snapshot.toolCount
      console.log(
        `CASE_PROGRESS ${testCase.id} tools=${snapshot.toolCount} ` +
        `latest=${snapshot.latestTool ?? 'unknown'}`
      )
    }
    if (snapshot.latest?.status === 'error') {
      throw new Error(
        `Real Codex session failed: ${snapshot.latest.error ?? 'unknown error'}`
      )
    }
    if (
      observedRunning &&
      snapshot.userSkill === testCase.id &&
      snapshot.latest?.status === 'ready' &&
      snapshot.frameStatus === 'ready' &&
      !snapshot.unresolvedPermission
    ) {
      return { durationMs: Date.now() - startedAt }
    }
    await delay(250)
  }
  throw new Error(`Timed out after ${timeoutMs} ms waiting for ${testCase.id}`)
}

async function waitForFinalCompile(client) {
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-compile-status') === 'success' &&
      !document.querySelector('.externalEditTransitionShield')`,
    {
      timeoutMs: 90_000,
      description: 'the final real Tylina compile and edit transition'
    }
  )
}

async function readUiEvidence(client) {
  return evaluateCdp(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    const frame = document.querySelector('.workspaceAgentDockFrame')
    const userMessages = [...document.querySelectorAll(
      '.workspaceAgentMessage[data-role="user"]'
    )]
    const agentMessages = [...document.querySelectorAll(
      '.workspaceAgentMessage[data-role="agent"]'
    )]
    return {
      compileStatus: root?.dataset.compileStatus ?? null,
      previewKind: root?.dataset.previewKind ?? null,
      agentStatus: frame?.dataset.status ?? null,
      userMessageCount: userMessages.length,
      agentMessageCount: agentMessages.length,
      selectedSkillIds: userMessages.map((message) =>
        message.querySelector('[data-agent-message-skill]')
          ?.getAttribute('data-agent-message-skill') ?? null
      ),
      mainFilePath: document.querySelector(
        '.workspaceFileButton[data-main="true"]'
      )?.getAttribute('data-workspace-file-path') ?? null,
      unresolvedPermissions: document.querySelectorAll(
        '.workspaceAgentPermissionActions'
      ).length,
      visibleText: document.querySelector('.workspaceAgentTranscript')
        ?.textContent?.slice(-12000) ?? ''
    }
  })()`)
}

async function readRecordedEvents(client) {
  return evaluateCdp(
    client,
    'structuredClone(window.__tylinaRealSkillAudit?.events ?? [])'
  )
}

async function resolveActiveMainFilePath({
  client,
  workspacePath,
  fallbackPath,
  events
}) {
  const observedMain = readCompletedToolCalls(events)
    .map((call) => readStructuredToolResult(call.output)?.mainFile)
    .filter((value) => typeof value === 'string')
    .at(-1)
  if (typeof observedMain === 'string') {
    const observedPath = resolve(workspacePath, observedMain)
    if (
      observedPath.startsWith(`${workspacePath}/`) &&
      existsSync(observedPath)
    ) return observedPath
  }
  const candidate = await evaluateCdp(client, `document.querySelector(
    '.workspaceFileButton[data-main="true"]'
  )?.getAttribute('data-workspace-file-path') ?? null`)
  if (
    typeof candidate === 'string' &&
    candidate.startsWith(`${workspacePath}/`) &&
    existsSync(candidate)
  ) return candidate
  return fallbackPath
}


async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
}

async function readFailureDiagnostic(client) {
  return evaluateCdp(client, `(() => ({
    rootStatus: document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-compile-status') ?? null,
    frameStatus: document.querySelector('.workspaceAgentDockFrame')
      ?.getAttribute('data-status') ?? null,
    transcript: document.querySelector('.workspaceAgentTranscript')
      ?.textContent?.slice(-12000) ?? '',
    events: (window.__tylinaRealSkillAudit?.events ?? []).slice(-80)
  }))()`)
}

async function waitForDevtoolsTarget(port, electron) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (
      electron.process.exitCode !== null ||
      electron.process.signalCode !== null
    ) {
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
      // Electron is still starting.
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

function launchAuditElectron({
  sidecarPath,
  mainFilePath,
  userDataPath,
  remoteDebuggingPort
}) {
  const processHandle = crossSpawn(
    electronExecutablePath,
    ['.', `--remote-debugging-port=${remoteDebuggingPort}`, mainFilePath],
    {
      cwd: resolve(repoRootPath, 'apps/desktop'),
      env: {
        ...process.env,
        TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
        TYLINA_BENCHMARK_SIDECAR_TRACE: '1',
        TYLINA_TINYMIST_SIDECAR: sidecarPath,
        TYLINA_USER_DATA_DIR: userDataPath
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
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
      await stopChildProcess(processHandle, {
        gracefulTimeoutMs: 500,
        interruptTimeoutMs: 1_000,
        terminateTimeoutMs: 2_000,
        killTimeoutMs: 1_000
      })
    }
  }
}

function readOptions(args) {
  const parsed = {
    skillIds: [],
    outputRootPath: '',
    timeoutMs: 360_000,
    failFast: false
  }
  for (const arg of args) {
    if (arg.startsWith('--skills=')) {
      parsed.skillIds = arg.slice('--skills='.length)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    } else if (arg.startsWith('--output=')) {
      parsed.outputRootPath = resolve(arg.slice('--output='.length))
    } else if (arg.startsWith('--timeout-ms=')) {
      parsed.timeoutMs = Number(arg.slice('--timeout-ms='.length))
    } else if (arg === '--fail-fast') {
      parsed.failFast = true
    } else {
      throw new Error(`Unknown real Codex Skill audit option: ${arg}`)
    }
  }
  if (!Number.isSafeInteger(parsed.timeoutMs) || parsed.timeoutMs < 10_000) {
    throw new Error('Real Codex Skill audit timeout must be at least 10000 ms')
  }
  return parsed
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}
