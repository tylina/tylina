#!/usr/bin/env node
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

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
import { createElectronViteCommand } from './preview-command.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const temporaryRootPath = await mkdtemp(join(tmpdir(), 'tylina-external-edit-smoke-'))
const userDataPath = join(temporaryRootPath, 'user-data')
await mkdir(userDataPath)
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchElectron({ userDataPath, remoteDebuggingPort })
let client

try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }]
  })
  await client.send('Page.bringToFront')
  await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      return Boolean(
        root?.dataset.compileStatus === 'success' &&
        document.querySelector('.typstIncrementalSvgRoot svg')
      )
    })()`,
    { timeoutMs: 60_000, description: 'the empty persisted Draft preview' }
  )

  const physicalMainFilePath = await waitForDraftMainFile(userDataPath)
  const draftAutosave = await verifyDraftAutosave(client, physicalMainFilePath)
  const missingFileRecovery = await verifyMissingFileRecovery(
    client,
    physicalMainFilePath
  )
  await openSlidesMode(client)
  await evaluateCdp(client, `(() => {
    const state = {
      active: false,
      startedAt: null,
      completedAt: null,
      phases: [],
      slidePages: []
    }
    const sample = () => {
      const status = document.querySelector(
        '[data-testid="external-edit-transition"]'
      )
      if (status && !state.active) {
        state.active = true
        state.startedAt = performance.now()
      }
      if (status) {
        const phase = status.getAttribute('data-phase')
        if (phase && state.phases.at(-1) !== phase) state.phases.push(phase)
        const pageIndex = document.querySelector(
          '[data-testid="document-preview"]'
        )?.getAttribute('data-slides-page-index')
        if (pageIndex && state.slidePages.at(-1) !== pageIndex) {
          state.slidePages.push(pageIndex)
        }
      } else if (state.active) {
        state.active = false
        state.completedAt = performance.now()
      }
    }
    new MutationObserver(sample).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true
    })
    sample()
    window.__tylinaExternalEditSmoke = state
  })()`)

  await rm(physicalMainFilePath)
  await delay(300)
  const replacementSource = createReplacementSource()
  await writeFile(physicalMainFilePath, replacementSource, 'utf8')

  // Do not focus, click, or evaluate the renderer while it handles the disk
  // replacement. A pointer or CDP call must not be needed to flush the update.
  await delay(8_000)

  const result = await evaluateCdp(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    const state = window.__tylinaExternalEditSmoke
    return {
      ...state,
      durationMs:
        state.startedAt !== null && state.completedAt !== null
          ? state.completedAt - state.startedAt
          : null,
      compileStatus: root?.dataset.compileStatus ?? null,
      transitionPresent: Boolean(
        document.querySelector('[data-testid="external-edit-transition"]')
      ),
      pageCount: document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      ).length
    }
  })()`)
  const persistedSource = await readFile(physicalMainFilePath, 'utf8')
  assertExternalEditResult({ result, persistedSource, replacementSource })
  console.log(JSON.stringify({
    draftAutosave,
    missingFileRecovery,
    externalEdit: result
  }, null, 2))
} catch (error) {
  throw new Error(
    `${error instanceof Error ? error.message : String(error)}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => undefined)
    client.close()
  }
  await child.dispose()
  await removeTemporaryRoot(temporaryRootPath)
}

function createReplacementSource() {
  const paragraphs = Array.from({ length: 18 }, (_, index) => [
    `== AI section ${index + 1}`,
    '',
    `This paragraph was rewritten by an external AI tool. ${index + 1}`,
    '',
    `- First external point ${index + 1}`,
    `- Second external point ${index + 1}`
  ].join('\n')).join('\n\n')
  return [
    '#set page(width: 420pt, height: 300pt, margin: 24pt)',
    '',
    '= External edit smoke test',
    '',
    paragraphs,
    ''
  ].join('\n')
}

function assertExternalEditResult({
  result,
  persistedSource,
  replacementSource
}) {
  if (persistedSource !== replacementSource) {
    throw new Error('Tylina overwrote the external replacement source')
  }
  if (
    result.startedAt === null ||
    result.completedAt === null ||
    result.transitionPresent ||
    result.compileStatus !== 'success' ||
    result.pageCount < 1 ||
    new Set(result.slidePages).size < 2 ||
    result.durationMs < 2_500 ||
    result.durationMs > 6_000
  ) {
    throw new Error(`Unexpected external edit result: ${JSON.stringify(result)}`)
  }
}

async function openSlidesMode(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.slidesModeButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Slides Mode button before external edit')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="document-preview"]')
      ?.getAttribute('data-slides-mode') === 'true'`,
    { timeoutMs: 5_000, description: 'Slides Mode before external edit' }
  )
}

async function verifyDraftAutosave(client, physicalMainFilePath) {
  await evaluateCdp(client, `(() => {
    const state = { issueKinds: [] }
    const sample = () => {
      const kind = document.querySelector('.workspaceSaveNotice')?.dataset.kind
      if (kind && state.issueKinds.at(-1) !== kind) state.issueKinds.push(kind)
    }
    new MutationObserver(sample).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true
    })
    sample()
    window.__tylinaDraftAutosaveSmoke = state
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const input = document.querySelector('[data-testid="document-input-bridge"]')
      input?.focus()
      return document.activeElement === input
    })()`,
    { timeoutMs: 5_000, description: 'the empty Draft input bridge to receive autosave input' }
  )

  const expectedSource = 'autosave'
  for (const character of expectedSource) {
    await client.send('Input.insertText', { text: character })
    await delay(260)
  }
  await waitForExactFileText(physicalMainFilePath, expectedSource, {
    timeoutMs: 5_000
  })
  const result = await evaluateCdp(client, `(() => ({
    issueKinds: window.__tylinaDraftAutosaveSmoke.issueKinds,
    visibleIssue:
      document.querySelector('.workspaceSaveNotice')?.dataset.kind ?? null
  }))()`)
  if (result.issueKinds.length > 0 || result.visibleIssue !== null) {
    throw new Error(`Ordinary Draft autosave raised a save issue: ${JSON.stringify(result)}`)
  }
  return {
    edits: expectedSource.length,
    persistedSource: expectedSource,
    issueKinds: result.issueKinds
  }
}

async function verifyMissingFileRecovery(client, physicalMainFilePath) {
  const insertedText = 'Edited while the original file was missing.'
  const startedAt = performance.now()
  await rm(physicalMainFilePath)
  await delay(250)
  const noticeVisibleDuringGrace = await evaluateCdp(
    client,
    `Boolean(document.querySelector('.workspaceSaveNotice[data-kind="missing"]'))`
  )
  if (noticeVisibleDuringGrace) {
    throw new Error('The missing-file notice appeared during the replacement grace period')
  }
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceSaveNotice[data-kind="missing"]'))`,
    { timeoutMs: 3_000, description: 'the persistent missing-file notice' }
  )
  const noticeVisibleAtMs = performance.now() - startedAt
  const inputBridgeFocused = await evaluateCdp(client, `(() => {
    const input = document.querySelector('[data-testid="document-input-bridge"]')
    input?.focus()
    return document.activeElement === input
  })()`)
  if (!inputBridgeFocused) {
    throw new Error('The Document input bridge was not editable while the file was missing')
  }
  await client.send('Input.insertText', { text: insertedText })
  await delay(750)
  if (existsSync(physicalMainFilePath)) {
    throw new Error('Editing a missing file silently recreated the original path')
  }
  const restoreClicked = await evaluateCdp(client, `(() => {
    const notice = document.querySelector(
      '.workspaceSaveNotice[data-kind="missing"]'
    )
    const button = notice?.querySelector('button')
    button?.click()
    return Boolean(button)
  })()`)
  if (!restoreClicked) {
    throw new Error('The missing-file notice did not expose a Restore action')
  }
  const restoredSource = await waitForFileText(physicalMainFilePath, {
    timeoutMs: 5_000
  })
  if (!restoredSource.includes(insertedText)) {
    throw new Error('Restore did not preserve edits made while the file was missing')
  }
  await waitForCdpValue(
    client,
    `!document.querySelector('.workspaceSaveNotice[data-kind="missing"]')`,
    { timeoutMs: 3_000, description: 'the missing-file notice to clear after Restore' }
  )
  return {
    noticeVisibleDuringGrace,
    noticeVisibleAtMs: Math.round(noticeVisibleAtMs),
    restoredBytes: Buffer.byteLength(restoredSource),
    preservedMissingEdit: true
  }
}

async function waitForFileText(path, { timeoutMs }) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const source = await readFile(path, 'utf8').catch(() => null)
    if (source !== null) return source
    await delay(25)
  }
  throw new Error(`Timed out waiting for restored file: ${path}`)
}

async function waitForExactFileText(path, expected, { timeoutMs }) {
  const deadline = Date.now() + timeoutMs
  let source = null
  while (Date.now() < deadline) {
    source = await readFile(path, 'utf8').catch(() => null)
    if (source === expected) return
    await delay(25)
  }
  throw new Error(
    `Timed out waiting for exact Draft autosave; expected ${JSON.stringify(expected)}, ` +
    `received ${JSON.stringify(source)}`
  )
}

async function waitForDraftMainFile(userDataPath) {
  const draftsPath = join(userDataPath, 'v1', 'drafts')
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const draftNames = await readdir(draftsPath).catch(() => [])
    for (const draftName of draftNames) {
      const mainFilePath = join(draftsPath, draftName, 'main.typ')
      const entry = await stat(mainFilePath).catch(() => null)
      if (entry?.isFile()) return mainFilePath
    }
    await delay(50)
  }
  throw new Error('Timed out waiting for the persisted empty Draft')
}

function launchElectron({ userDataPath, remoteDebuggingPort }) {
  const command = createElectronViteCommand({
    mode: 'preview',
    remoteDebuggingPort
  })
  const processHandle = crossSpawn(command.command, command.args, {
    cwd: repoRootPath,
    env: {
      ...process.env,
      TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
      TYLINA_TINYMIST_SIDECAR: sidecarPath,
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
  const expectedPrefix = join(tmpdir(), 'tylina-external-edit-smoke-')
  if (!path.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke-test path: ${path}`)
  }
  await rm(path, { recursive: true, force: true })
}
