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
import { verifyMixedLineEndings } from '../../apps/desktop/tests/integrations/electron-mixed-line-endings.mjs'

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
const conflictScreenshotPath = join(
  tmpdir(),
  `tylina-workspace-conflict-${process.pid}.png`
)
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
        document.querySelector('.typstIncrementalSvgRoot svg') &&
        document.querySelector('[data-testid="document-input-bridge"]') &&
        document.querySelector('[data-testid="source-caret"][data-primary="true"]')
      )
    })()`,
    { timeoutMs: 60_000, description: 'the editable empty persisted Draft preview' }
  )

  const physicalMainFilePath = await waitForDraftMainFile(userDataPath)
  const webTypstPaste = await verifyWebTypstPaste(client, physicalMainFilePath)
  await verifyMixedLineEndings(client, physicalMainFilePath)
  const draftPathMenu = await verifyDraftPathMenu(client, physicalMainFilePath)
  const draftAutosave = await verifyDraftAutosave(client, physicalMainFilePath)
  const missingFileRecovery = await verifyMissingFileRecovery(
    client,
    physicalMainFilePath
  )
  const conflictResolution = await verifyDraftConflictResolution(
    client,
    physicalMainFilePath,
    conflictScreenshotPath
  )
  await openSlidesMode(client)
  await evaluateCdp(client, `(() => {
    const state = {
      active: false,
      startedAt: null,
      completedAt: null,
      phases: [],
      slidePages: [],
      highlightSamples: 0,
      minimumHighlightOpacity: 1
    }
    const sample = () => {
      const status = document.querySelector(
        '[data-testid="external-edit-transition"]'
      )
      for (const box of document.querySelectorAll('[data-testid="external-edit-transition-box"]')) {
        state.highlightSamples++
        state.minimumHighlightOpacity = Math.min(state.minimumHighlightOpacity, Number(getComputedStyle(box).opacity))
      }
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
      remainingHighlightCount: document.querySelectorAll('[data-testid="external-edit-transition-box"]').length,
      pageCount: document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      ).length
    }
  })()`)
  const persistedSource = await readFile(physicalMainFilePath, 'utf8')
  assertExternalEditResult({ result, persistedSource, replacementSource })
  console.log(JSON.stringify({
    draftPathMenu,
    webTypstPaste,
    draftAutosave,
    conflictResolution,
    missingFileRecovery,
    externalEdit: result
  }, null, 2))
} catch (error) {
  throw new Error(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n` +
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

async function verifyDraftPathMenu(client, physicalMainFilePath) {
  await evaluateCdp(client, `(() => {
    const sidebar = document.querySelector('[data-testid="workspace-sidebar"]')
    if (sidebar?.getAttribute('data-collapsed') === 'true') {
      document.querySelector('.workspaceSidebarTopToggle')?.click()
    }
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="workspace-sidebar"]')
      ?.getAttribute('data-collapsed') === 'false'`,
    { timeoutMs: 5_000, description: 'the expanded workspace sidebar' }
  )
  await evaluateCdp(client, `(() => {
    const body = document.querySelector('.workspaceSidebarBody')
    if (body?.getAttribute('data-sidebar-view') !== 'workspaces') {
      document.querySelector('[data-sidebar-view-toggle]')?.click()
    }
  })()`)
  const point = await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '.workspaceRecentButton[data-recent-kind="untitled"]'
      )
      const bounds = button?.getBoundingClientRect()
      return bounds?.width && bounds.height
        ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
        : null
    })()`,
    { timeoutMs: 5_000, description: 'the persisted Draft recent item' }
  )
  await openContextMenuAt(client, point)
  const menu = await waitForWorkspaceContextMenu(client)
  const required = ['rename', 'show-info', 'open-default', 'copy-full-path', 'reveal']
  if (!menu.insideViewport || required.some((action) => !menu.actions.includes(action))) {
    throw new Error(`Draft path menu is incomplete: ${JSON.stringify(menu)}`)
  }
  await clickWorkspaceAction(client, 'copy-full-path')
  const recentCopiedPath = await waitForClipboardPlainText(
    client,
    physicalMainFilePath,
    'the Draft recent real path'
  )

  await evaluateCdp(client, `(() => {
    document.querySelector('[data-sidebar-view-toggle]')?.click()
  })()`)
  const treePoint = await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '[data-workspace-file-path][data-main="true"]'
      )
      const bounds = button?.getBoundingClientRect()
      return bounds?.width && bounds.height
        ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
        : null
    })()`,
    { timeoutMs: 5_000, description: 'the Draft main file tree item' }
  )
  await openContextMenuAt(client, treePoint)
  const treeMenu = await waitForWorkspaceContextMenu(client)
  if (!treeMenu.insideViewport || required.some((action) => !treeMenu.actions.includes(action))) {
    throw new Error(`Draft file-tree path menu is incomplete: ${JSON.stringify(treeMenu)}`)
  }
  await clickWorkspaceAction(client, 'copy-full-path')
  const treeCopiedPath = await waitForClipboardPlainText(
    client,
    physicalMainFilePath,
    'the Draft file-tree real path'
  )
  return { ...menu, recentCopiedPath, tree: { ...treeMenu, treeCopiedPath } }
}

async function openContextMenuAt(client, point) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'right',
    buttons: 2,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'right',
    buttons: 0,
    clickCount: 1
  })
}

async function waitForWorkspaceContextMenu(client) {
  return waitForCdpValue(
    client,
    `(() => {
      const menu = document.querySelector('.workspaceContextMenu')
      if (!(menu instanceof HTMLElement)) return null
      const actions = [...menu.querySelectorAll('[data-workspace-action]')]
        .map((button) => button.getAttribute('data-workspace-action'))
      const bounds = menu.getBoundingClientRect()
      return {
        actions,
        insideViewport: bounds.left >= 0 && bounds.top >= 0 &&
          bounds.right <= window.innerWidth && bounds.bottom <= window.innerHeight
      }
    })()`,
    { timeoutMs: 5_000, description: 'the workspace context menu' }
  )
}

async function clickWorkspaceAction(client, action) {
  const clicked = await evaluateCdp(client, `(() => {
    const button = document.querySelector(
      '[data-workspace-action=${JSON.stringify(action)}]'
    )
    if (!(button instanceof HTMLButtonElement)) return false
    button.click()
    return true
  })()`)
  if (!clicked) throw new Error(`Could not click workspace action ${action}`)
}

async function waitForClipboardPlainText(client, expected, description) {
  return waitForCdpValue(
    client,
    `(async () => {
      const payload = await window.tylina?.contentImport?.readClipboard?.()
      return payload?.plainText === ${JSON.stringify(expected)} ? payload.plainText : null
    })()`,
    { timeoutMs: 5_000, description }
  )
}

async function verifyWebTypstPaste(client, physicalMainFilePath) {
  const source = await readFile(join(
    repoRootPath,
    'apps/desktop/tests/fixtures/performance/touying-complex.typ'
  ), 'utf8')
  const highlighted = escapeHtml(source).replaceAll(
    '#',
    '<span class="pl-k">#</span>'
  )
  const html = [
    '<div class="highlight highlight-source-typst notranslate position-relative overflow-auto">',
    `<pre>${highlighted}</pre>`,
    '</div>'
  ].join('')
  const pasteDispatch = await evaluateCdp(client, `(() => {
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    if (!(bridge instanceof HTMLTextAreaElement)) {
      return { accepted: false, reason: 'missing-input-bridge' }
    }
    bridge.focus()
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', ${JSON.stringify(source)})
    clipboard.setData('text/markdown', ${JSON.stringify(source)})
    clipboard.setData('text/html', ${JSON.stringify(html)})
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: clipboard
    })
    const dispatchReturned = bridge.dispatchEvent(event)
    return {
      accepted: !dispatchReturned && event.defaultPrevented,
      activeTestId: document.activeElement?.getAttribute('data-testid') ?? null,
      clipboardTypes: [...clipboard.types],
      defaultPrevented: event.defaultPrevented,
      dispatchReturned,
      insideDocument: Boolean(bridge.closest('.documentSurface')),
      insideEditorShell: Boolean(bridge.closest('.editorShell'))
    }
  })()`)
  if (!pasteDispatch.accepted) {
    throw new Error(
      `The web Typst clipboard event was not accepted: ${JSON.stringify(pasteDispatch)}`
    )
  }

  await waitForExactFileText(physicalMainFilePath, source, { timeoutMs: 20_000 })
  const rendered = await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      const text = document.querySelector('.typstIncrementalSvgRoot')?.textContent ?? ''
      return root?.dataset.compileStatus === 'success' && text.includes('Simple Animation')
        ? { compileStatus: root.dataset.compileStatus, renderedSlides: true }
        : null
    })()`,
    { timeoutMs: 30_000, description: 'the compiled GitHub Touying Full Example paste' }
  )
  const modifiers = process.platform === 'darwin' ? 4 : 2
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'z',
    code: 'KeyZ',
    modifiers,
    windowsVirtualKeyCode: 90
  })
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'z',
    code: 'KeyZ',
    modifiers,
    windowsVirtualKeyCode: 90
  })
  await waitForExactFileText(physicalMainFilePath, '', { timeoutMs: 8_000 })
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-compile-status') === 'success'`,
    { timeoutMs: 8_000, description: 'the empty Draft after undoing web Typst paste' }
  )
  return {
    bytes: Buffer.byteLength(source),
    ...rendered,
    undoRestoredEmptyDraft: true
  }
}

function escapeHtml(source) {
  return source
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function createReplacementSource() {
  const pages = Array.from({ length: 8 }, (_, index) => [
    index === 0 ? '' : '#pagebreak()',
    `= AI page ${index + 1}`
  ].filter(Boolean).join('\n\n')).join('\n\n')
  return [
    '#set page(width: 420pt, height: 300pt, margin: 24pt)',
    '',
    '#outline()',
    '',
    '#pagebreak()',
    '',
    pages,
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
  const visitedPages = result.slidePages
    .map((pageIndex) => Number(pageIndex))
    .filter(Number.isFinite)
  const terminalPageIndex = result.pageCount - 1
  if (
    result.startedAt === null ||
    result.completedAt === null ||
    result.transitionPresent ||
    result.remainingHighlightCount !== 0 ||
    result.highlightSamples < 1 ||
    result.minimumHighlightOpacity < 0.7 ||
    result.compileStatus !== 'success' ||
    result.pageCount < 1 ||
    new Set(result.slidePages).size < 2 ||
    !visitedPages.includes(terminalPageIndex) ||
    result.durationMs < 2_900 ||
    result.durationMs > 7_500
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

async function verifyDraftConflictResolution(
  client,
  physicalMainFilePath,
  screenshotPath
) {
  const before = await readFile(physicalMainFilePath, 'utf8')
  const currentMarker = ' currentVersion'
  await focusDocumentInput(client)
  await client.send('Input.insertText', { text: currentMarker })
  await writeFile(physicalMainFilePath, 'external-version', 'utf8')
  await waitForConflictNotice(client)
  const actions = await readConflictActions(client)
  if (actions.join('|') !== '另存为…|使用外部版本|使用当前修改') {
    throw new Error(`Unexpected conflict actions: ${JSON.stringify(actions)}`)
  }
  await captureScreenshot(client, screenshotPath)
  await evaluateCdp(client, `document.querySelector(
    '[data-workspace-conflict-action="current"]'
  )?.click()`)
  const expectedCurrent = `${before}${currentMarker}`
  await waitForExactFileText(physicalMainFilePath, expectedCurrent, {
    timeoutMs: 5_000
  })
  await waitForConflictNoticeToClear(client)

  const externalMarker = 'external-version-kept'
  await focusDocumentInput(client)
  await client.send('Input.insertText', { text: ' localVersionDiscarded' })
  await writeFile(physicalMainFilePath, externalMarker, 'utf8')
  await waitForConflictNotice(client)
  await evaluateCdp(client, `document.querySelector(
    '[data-workspace-conflict-action="external"]'
  )?.click()`)
  await waitForConflictNoticeToClear(client)
  await delay(750)
  const persisted = await readFile(physicalMainFilePath, 'utf8')
  if (persisted !== externalMarker) {
    throw new Error('Choosing the external version was overwritten by local autosave')
  }
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="tylina-root"]')
      ?.getAttribute('data-compile-status') === 'success'`,
    { timeoutMs: 5_000, description: 'the chosen external conflict version' }
  )
  await waitForCdpValue(
    client,
    `!document.querySelector('[data-testid="external-edit-transition"]')`,
    { timeoutMs: 8_000, description: 'the external conflict transition to finish' }
  )
  return {
    actions,
    keptCurrentVersion: true,
    keptExternalVersion: true,
    screenshotPath
  }
}

async function focusDocumentInput(client) {
  const focused = await evaluateCdp(client, `(() => {
    const input = document.querySelector('[data-testid="document-input-bridge"]')
    input?.focus()
    return document.activeElement === input
  })()`)
  if (!focused) throw new Error('The Document input bridge could not receive conflict edits')
}

async function waitForConflictNotice(client) {
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '.workspaceSaveNotice[data-kind="conflict"]'
    ))`,
    { timeoutMs: 5_000, description: 'the external edit conflict notice' }
  )
}

async function waitForConflictNoticeToClear(client) {
  await waitForCdpValue(
    client,
    `!document.querySelector('.workspaceSaveNotice[data-kind="conflict"]')`,
    { timeoutMs: 5_000, description: 'the resolved external edit conflict' }
  )
}

async function readConflictActions(client) {
  return evaluateCdp(client, `[...document.querySelectorAll(
    '.workspaceSaveNotice[data-kind="conflict"] button'
  )].map((button) => button.textContent?.trim() ?? '')`)
}

async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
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
