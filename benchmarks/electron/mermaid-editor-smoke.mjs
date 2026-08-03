#!/usr/bin/env node

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

import {
  getBenchmarkRepoRootPath,
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from '../lib/catalog.mjs'
import { connectCdp, delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { selectGeneratedSemanticSourceRange } from './generated-semantic-interactions.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { installInstrumentation, waitForEditorReady } from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const fixture = loadBenchmarkFixture(
  readBenchmarkCatalog({ fixtureIds: ['generated-semantics'] })[0]
)
const mermaidStart = fixture.source.indexOf('```mermaid')
const mermaidEndMarker = '\n\n#rect('
const mermaidEnd = fixture.source.indexOf(mermaidEndMarker, mermaidStart)
if (mermaidStart < 0 || mermaidEnd < 0) {
  throw new Error('Generated-semantics fixture has no unique Mermaid block')
}

const temporaryRootPath = mkdtempSync(join(tmpdir(), 'tylina-mermaid-smoke-'))
const workspacePath = join(temporaryRootPath, 'workspace')
const userDataPath = join(temporaryRootPath, 'user-data')
mkdirSync(workspacePath)
mkdirSync(userDataPath)
const mainFilePath = materializeElectronFixtureWorkspace({ fixture, workspacePath })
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
  await waitForEditorReady(client)
  await installInstrumentation(client)
  await focusFixtureEditTarget(client, {
    markerOffset: fixture.editOffset,
    markerLength: fixture.editMarker.length,
    workspaceRootPath: workspacePath,
    mainFilePath,
    source: fixture.source
  })
  await selectGeneratedSemanticSourceRange(client, {
    startOffset: mermaidStart,
    endOffset: mermaidEnd,
    workspaceRootPath: workspacePath,
    mainFilePath,
    source: fixture.source
  })

  const openStartedAt = performance.now()
  await clickVisibleButton(client, '[data-selection-action="editMermaid"]')
  const opened = await waitForCdpValue(
    client,
    `(() => {
      const dialog = document.querySelector('[aria-labelledby="mermaid-editor-title"]')
      const canvas = dialog?.querySelector('[data-testid="openflowkit-mermaid-canvas"]')
      const nodes = [...(dialog?.querySelectorAll('.react-flow__node') ?? [])]
      const preview = dialog?.querySelector('.mermaidEditorPreviewPages img')
      const toolbar = dialog?.querySelector('.openFlowKitFloatingToolbar')
      const inspector = dialog?.querySelector('.openFlowKitInspector')
      const canvasRect = canvas?.getBoundingClientRect()
      const nodeRects = nodes.map((node) => {
        const bounds = node.getBoundingClientRect()
        return {
          left: Math.round(bounds.left),
          top: Math.round(bounds.top),
          width: Math.round(bounds.width),
          height: Math.round(bounds.height)
        }
      })
      const separated = nodeRects.length === 2 && (
        Math.abs(nodeRects[0].left - nodeRects[1].left) > 20 ||
        Math.abs(nodeRects[0].top - nodeRects[1].top) > 20
      )
      const fitted = canvasRect && nodeRects.every((bounds) =>
        bounds.left >= canvasRect.left + 4 &&
        bounds.top >= canvasRect.top + 4 &&
        bounds.left + bounds.width <= canvasRect.right - 4 &&
        bounds.top + bounds.height <= canvasRect.bottom - 4
      )
      if (
        !(dialog instanceof HTMLElement) ||
        !(canvas instanceof HTMLElement) ||
        !(toolbar instanceof HTMLElement) ||
        !(inspector instanceof HTMLElement) ||
        !(preview instanceof HTMLImageElement) ||
        !preview.complete ||
        nodes.length !== 2 ||
        !separated ||
        !fitted
      ) return null
      return {
        family: canvas.closest('[data-diagram-type]')?.getAttribute('data-diagram-type'),
        nodes: nodes.length,
        nodeRects,
        templates: dialog.querySelectorAll('.mermaidEditorTemplatePicker option').length,
        toolbarButtons: toolbar.querySelectorAll('button').length,
        inspectorWidth: Math.round(inspector.getBoundingClientRect().width),
        canvasWidth: Math.round(canvas.getBoundingClientRect().width),
        canvasHeight: Math.round(canvas.getBoundingClientRect().height),
        previewWidth: preview.naturalWidth,
        previewHeight: preview.naturalHeight
      }
    })()`,
    { timeoutMs: 20_000, description: 'the real OpenFlowKit Mermaid canvas and preview' }
  )
  const coldOpenMs = performance.now() - openStartedAt
  assertOpenedState(opened)
  await delay(300)
  await captureRequestedScreenshot(client)

  const firstNode = await waitForCdpValue(
    client,
    `(() => {
      const node = document.querySelector(
        '[aria-labelledby="mermaid-editor-title"] .react-flow__node'
      )
      if (!(node instanceof HTMLElement)) return null
      const bounds = node.getBoundingClientRect()
      return bounds.width > 0 && bounds.height > 0
        ? {
            left: bounds.left,
            top: bounds.top,
            width: bounds.width,
            height: bounds.height
          }
        : null
    })()`,
    { timeoutMs: 5_000, description: 'a current OpenFlowKit node hit target' }
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: firstNode.left + firstNode.width / 2,
    y: firstNode.top + firstNode.height / 2,
    button: 'right',
    buttons: 2,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: firstNode.left + firstNode.width / 2,
    y: firstNode.top + firstNode.height / 2,
    button: 'right',
    buttons: 0,
    clickCount: 1
  })
  const contextMenuItems = await waitForCdpValue(
    client,
    `(() => {
      const menu = document.querySelector('.openFlowKitContextMenu')
      if (!(menu instanceof HTMLElement)) return null
      const bounds = menu.getBoundingClientRect()
      const items = menu.querySelectorAll('button[role="menuitem"]').length
      return items >= 5 && bounds.left >= 0 && bounds.top >= 0 &&
        bounds.right <= window.innerWidth && bounds.bottom <= window.innerHeight
        ? items
        : null
    })()`,
    { timeoutMs: 5_000, description: 'the viewport-safe OpenFlowKit node context menu' }
  )
  await captureScreenshotFromEnvironment(client, 'TYLINA_BENCH_CONTEXT_SCREENSHOT')
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' })
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' })

  const baseRevision = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.at(-1)?.detail?.sourceRevision'
  )
  await clickVisibleButton(client, '.openFlowKitFloatingToolbar [data-action="add"]')
  await clickVisibleButton(
    client,
    '.mermaidEditorInputTabs [role="tab"]:nth-child(2)'
  )
  const editedSource = await waitForCdpValue(
    client,
    `(() => {
      const textarea = document.querySelector('#mermaid-editor-source')
      return textarea instanceof HTMLTextAreaElement && textarea.value.includes('Node3')
        ? textarea.value
        : null
    })()`,
    { timeoutMs: 5_000, description: 'the semantic Mermaid source edit' }
  )
  if (!editedSource.startsWith('flowchart ') || !editedSource.includes('Node3')) {
    throw new Error(`Canvas edit produced unexpected source: ${editedSource}`)
  }

  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const commit = document.querySelector('.mermaidEditorFooter .isPrimary')
      return detail?.compileStatus === 'success' &&
        commit instanceof HTMLButtonElement && !commit.disabled
        ? true
        : null
    })()`,
    { timeoutMs: 20_000, description: 'a compilable semantic Mermaid draft' }
  )

  await clickVisibleButton(client, '.mermaidEditorFooter .isPrimary')
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return !document.querySelector('.mermaidEditorTool') &&
        detail?.sourceRevision === ${baseRevision + 1} &&
        detail?.compileStatus === 'success'
        ? true
        : null
    })()`,
    { timeoutMs: 20_000, description: 'the committed Mermaid source revision' }
  )
  await waitForFileText(mainFilePath, (text) => text.includes('Node3'))

  process.stdout.write(`${JSON.stringify({
    ...opened,
    contextMenuItems,
    coldOpenMs: Math.round(coldOpenMs * 10) / 10,
    committedRevisionDelta: 1,
    sourcePersisted: true
  }, null, 2)}\n`)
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
  const expectedPrefix = join(tmpdir(), 'tylina-mermaid-smoke-')
  if (!temporaryRootPath.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke path: ${temporaryRootPath}`)
  }
  rmSync(temporaryRootPath, { recursive: true, force: true })
}

function assertOpenedState(state) {
  if (
    state.family !== 'flowchart' ||
    state.nodes !== 2 ||
    state.nodeRects.length !== 2 ||
    state.templates !== 8 ||
    state.toolbarButtons < 7 ||
    state.inspectorWidth < 200 ||
    state.canvasWidth < 300 ||
    state.canvasHeight < 240 ||
    state.previewWidth < 1 ||
    state.previewHeight < 1
  ) {
    throw new Error(`Mermaid modal is not visibly usable: ${JSON.stringify(state)}`)
  }
}

async function clickVisibleButton(client, selector) {
  const point = await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(${JSON.stringify(selector)})
      if (!(button instanceof HTMLButtonElement) || button.disabled) return null
      const bounds = button.getBoundingClientRect()
      return bounds.width > 0 && bounds.height > 0
        ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
        : null
    })()`,
    { timeoutMs: 8_000, description: `the visible button ${selector}` }
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

async function captureRequestedScreenshot(client) {
  await captureScreenshotFromEnvironment(client, 'TYLINA_BENCH_SCREENSHOT')
}

async function captureScreenshotFromEnvironment(client, environmentKey) {
  const screenshotPath = process.env[environmentKey]?.trim()
  if (!screenshotPath) return
  const outputPath = resolve(screenshotPath)
  mkdirSync(dirname(outputPath), { recursive: true })
  const screenshot = await client.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(outputPath, Buffer.from(screenshot.data, 'base64'))
}

async function waitForFileText(path, predicate) {
  const deadline = Date.now() + 8_000
  let observed = ''
  while (Date.now() < deadline) {
    observed = readFileSync(path, 'utf8')
    if (predicate(observed)) return observed
    await delay(40)
  }
  throw new Error(
    `Committed Mermaid canvas edit did not reach the workspace source: ${observed}`
  )
}
