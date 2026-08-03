#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import {
  connectCdp,
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { waitForEditorReady } from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const temporaryRootPath = await mkdtemp(join(tmpdir(), 'tylina-nodes-argument-smoke-'))
const workspacePath = join(temporaryRootPath, 'workspace')
const userDataPath = join(temporaryRootPath, 'user-data')
const mainFilePath = join(workspacePath, 'main.typ')
const screenshotPath = process.env.TYLINA_NODES_ARGUMENT_SCREENSHOT?.trim() ||
  join(tmpdir(), `tylina-nodes-argument-${process.pid}.png`)
await mkdir(workspacePath)
await mkdir(userDataPath)
await writeFile(mainFilePath, [
  '#set page(width: 240pt, height: 150pt)',
  '#let card(value, spacing: 0.5em) = box(inset: spacing)[#value]',
  '#card(42, spacing: 0.5em)',
  ''
].join('\n'))

const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchBenchmarkElectron({
  electronMode: 'preview',
  repoRootPath,
  sidecarPath,
  mainFilePath,
  userDataPath,
  remoteDebuggingPort
})
let client

try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Page.bringToFront')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1180,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false
  })
  await waitForEditorReady(client)
  await evaluateCdp(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    if (root?.getAttribute('data-workspace-sidebar-collapsed') === 'true') {
      document.querySelector('.workspaceSidebarTopToggle')?.click()
    }
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-workspace-sidebar-collapsed') === 'false' &&
      Boolean(document.querySelector('[data-sidebar-tool="nodes"]'))`,
    { timeoutMs: 5_000, description: 'the open workspace sidebar' }
  )
  await evaluateCdp(client, `document.querySelector(
    '[data-sidebar-tool="nodes"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.documentNodesTree'))`,
    { timeoutMs: 15_000, description: 'the provider-backed Nodes tree' }
  )

  await expandCall(client, '#card(42, spacing: 0.5em)')
  await openArgument(client, 'spacing: 0.5em')
  await captureScreenshot(client, screenshotPath)

  await changeArgumentValue(client, '(')
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-compile-status') === 'failed'`,
    { timeoutMs: 15_000, description: 'the invalid argument draft failure' }
  )
  await evaluateCdp(client, `document.querySelector(
    '[data-node-argument-input]'
  )?.blur()`)
  await waitForArgumentEditorClosed(client)
  await waitForEditorReady(client)
  await expandCall(client, '#card(42, spacing: 0.5em)')
  await waitForArgument(client, 'spacing: 0.5em')

  await openArgument(client, 'spacing: 0.5em')
  await changeArgumentValue(client, '1em')
  await delay(350)
  await dispatchKey(client, 'Enter')
  await waitForArgumentEditorClosed(client)
  await waitForEditorReady(client)
  await expandCall(client, '#card(42, spacing: 1em)')
  await waitForArgument(client, 'spacing: 1em')

  await openArgument(client, '42')
  await dispatchKey(client, 'Escape')
  await waitForArgumentEditorClosed(client)
  await waitForArgument(client, '42')

  const result = await evaluateCdp(client, `(() => ({
    compileStatus: document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-compile-status') ?? null,
    activeInputs: document.querySelectorAll('[data-node-argument-input]').length,
    duplicateDocumentInputs: document.querySelectorAll(
      '.documentSelectionBubble input'
    ).length,
    namedArgument: [...document.querySelectorAll(
      '[data-node-argument-editable="true"] strong'
    )].some((item) => item.textContent?.trim() === 'spacing: 1em'),
    positionalArgument: [...document.querySelectorAll(
      '[data-node-argument-editable="true"] strong'
    )].some((item) => item.textContent?.trim() === '42')
  }))()`)
  if (
    result.compileStatus !== 'success' ||
    result.activeInputs !== 0 ||
    result.duplicateDocumentInputs !== 0 ||
    !result.namedArgument ||
    !result.positionalArgument
  ) {
    throw new Error(`Unexpected Nodes argument result: ${JSON.stringify(result)}`)
  }
  console.log(JSON.stringify({ ...result, screenshotPath }, null, 2))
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
  const expectedPrefix = join(tmpdir(), 'tylina-nodes-argument-smoke-')
  if (!temporaryRootPath.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke path: ${temporaryRootPath}`)
  }
  await rm(temporaryRootPath, { recursive: true, force: true })
}

async function expandCall(client, preview) {
  await waitForCdpValue(
    client,
    `(() => {
      const row = [...document.querySelectorAll('[data-document-node-id]')]
        .find((candidate) => candidate.querySelector('.documentNodeSelect strong')
          ?.textContent?.trim() === ${JSON.stringify(preview)})
      if (!row) return false
      const disclosure = row.querySelector('.documentNodeDisclosure')
      if (disclosure && row.parentElement?.getAttribute('aria-expanded') !== 'true') {
        disclosure.click()
      }
      return true
    })()`,
    { timeoutMs: 15_000, description: `the ${preview} call node` }
  )
}

async function waitForArgument(client, preview) {
  await waitForCdpValue(
    client,
    `(() => [...document.querySelectorAll(
      '[data-node-argument-editable="true"] strong'
    )].some((item) => item.textContent?.trim() === ${JSON.stringify(preview)}))()`,
    { timeoutMs: 10_000, description: `the ${preview} argument node` }
  )
}

async function openArgument(client, preview) {
  await waitForArgument(client, preview)
  const point = await evaluateCdp(client, `(() => {
    const control = [...document.querySelectorAll(
      '[data-node-argument-editable="true"]'
    )].find((item) => item.querySelector('strong')?.textContent?.trim() ===
      ${JSON.stringify(preview)})
    const rect = control?.getBoundingClientRect()
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
  })()`)
  if (!point) throw new Error(`The ${preview} argument has no viewport point`)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 1,
    x: point.x,
    y: point.y
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 1,
    x: point.x,
    y: point.y
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 2,
    x: point.x,
    y: point.y
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 2,
    x: point.x,
    y: point.y
  })
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('[data-node-argument-input]'))`,
    { timeoutMs: 10_000, description: `the ${preview} inline argument input` }
  )
}

async function changeArgumentValue(client, value) {
  await evaluateCdp(client, `(() => {
    const input = document.querySelector('[data-node-argument-input]')
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )?.set
    if (!(input instanceof HTMLInputElement) || !setter) return false
    setter.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
}

async function dispatchKey(client, key) {
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key })
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key })
}

async function waitForArgumentEditorClosed(client) {
  await waitForCdpValue(
    client,
    `!document.querySelector('[data-node-argument-input]')`,
    { timeoutMs: 15_000, description: 'the inline argument editor to close' }
  )
}

async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
}
