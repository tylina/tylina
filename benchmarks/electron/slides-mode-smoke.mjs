#!/usr/bin/env node

import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import {
  getBenchmarkRepoRootPath,
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from '../lib/catalog.mjs'
import { connectCdp, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { installInstrumentation, waitForEditorReady } from './instrumentation.mjs'
import { measureSlidesMode } from './viewport.mjs'
import {
  drainSidecarPerformanceSamples,
  summarizeSidecarRequestCounts
} from './metrics.mjs'
import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'
import { seedElectronWorkspaceSession } from './workspace-session-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const screenshotDirectory = process.env.TYLINA_BENCH_SCREENSHOT_DIR?.trim()
  ? resolve(process.env.TYLINA_BENCH_SCREENSHOT_DIR)
  : null
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}
const externalFixturePath = process.env.TYLINA_BENCH_FIXTURE?.trim()
const fixtureDefinition = readBenchmarkCatalog(externalFixturePath
  ? {
      externalFixturePath,
      externalFixtureName: process.env.TYLINA_BENCH_FIXTURE_NAME,
      externalEditMarker: process.env.TYLINA_BENCH_EDIT_MARKER
    }
  : { fixtureIds: ['touying'] })[0]
if (!fixtureDefinition) throw new Error('Missing Slides benchmark fixture')
const fixture = loadBenchmarkFixture(fixtureDefinition)
const temporaryRootPath = mkdtempSync(join(tmpdir(), 'tylina-electron-slides-'))
const workspacePath = join(temporaryRootPath, 'workspace')
const userDataPath = join(temporaryRootPath, 'user-data')
mkdirSync(workspacePath)
mkdirSync(userDataPath)
const mainFilePath = materializeElectronFixtureWorkspace({ fixture, workspacePath })
if (fixture.workspaceRoot) {
  seedElectronWorkspaceSession({ fixture, mainFilePath, userDataPath, workspacePath })
}
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchBenchmarkElectron({
  electronMode: 'preview',
  repoRootPath,
  sidecarPath,
  mainFilePath: fixture.workspaceRoot ? null : mainFilePath,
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
  client.on('Runtime.consoleAPICalled', ({ args, type }) => {
    if (type !== 'error' && type !== 'warning') return
    const message = args.map((argument) =>
      argument.value ?? argument.description ?? argument.type
    ).join(' ')
    process.stderr.write(`[renderer:${type}] ${message}\n`)
  })
  await waitForEditorReady(client, { mainFilePath })
  const landscapeSuggestion = fixture.id === 'touying'
    ? await waitForCdpValue(
        client,
        `(() => {
          const notice = document.querySelector('[data-slides-mode-suggestion]')
          const switchButton = notice?.querySelector(
            '[data-slides-mode-suggestion-action="switch"]'
          )
          const neverButton = notice?.querySelector(
            '[data-slides-mode-suggestion-action="never"]'
          )
          if (
            !(notice instanceof HTMLElement) ||
            !(switchButton instanceof HTMLButtonElement) ||
            !(neverButton instanceof HTMLButtonElement)
          ) return null
          const bounds = notice.getBoundingClientRect()
          return {
            fullyVisible: bounds.top >= 0 && bounds.left >= 0 &&
              bounds.right <= innerWidth && bounds.bottom <= innerHeight,
            switchLabel: switchButton.textContent?.trim() ?? '',
            neverLabel: neverButton.textContent?.trim() ?? ''
          }
        })()`,
        { timeoutMs: 1_500, description: 'landscape Slides Mode suggestion' }
      )
    : null
  if (landscapeSuggestion && !landscapeSuggestion.fullyVisible) {
    throw new Error('Landscape Slides Mode suggestion was clipped by the window')
  }
  if (landscapeSuggestion) {
    const neverTarget = await evaluateCdp(client, `(() => {
      const button = document.querySelector(
        '[data-slides-mode-suggestion-action="never"]'
      )
      if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Missing landscape suggestion dismissal')
      }
      const bounds = button.getBoundingClientRect()
      return {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2
      }
    })()`)
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: neverTarget.x,
      y: neverTarget.y,
      button: 'left',
      buttons: 1,
      clickCount: 1
    })
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: neverTarget.x,
      y: neverTarget.y,
      button: 'left',
      buttons: 0,
      clickCount: 1
    })
    await waitForCdpValue(
      client,
      `document.querySelector('[data-slides-mode-suggestion]') === null &&
        localStorage.getItem('tylina.slidesModeSuggestionDisabled') === 'true'`,
      { timeoutMs: 1_000, description: 'persistent landscape suggestion dismissal' }
    )
  }
  await installInstrumentation(client)
  await focusFixtureEditTarget(client, {
    mainFilePath,
    markerLength: fixture.editMarker.length,
    markerOffset: fixture.editOffset,
    source: fixture.source,
    workspaceRootPath: workspacePath
  })
  child.clearLog()
  const pageCount = await evaluateCdp(
    client,
    "document.querySelectorAll('.typst-page').length"
  )
  const result = await measureSlidesMode(client, {
    fixtureId: fixture.id,
    fixtureSource: fixture.source,
    pageCount,
    screenshotDirectory
  })
  const requestCounts = summarizeSidecarRequestCounts(
    drainSidecarPerformanceSamples(child)
  )
  const constructorRequests = requestCounts.discoverSlideConstructors ?? 0
  if (fixture.id === 'touying' && constructorRequests !== 2) {
    throw new Error(
      `Slides Mode issued ${constructorRequests} constructor discovery requests; expected 2`
    )
  }
  process.stdout.write(`${JSON.stringify({
    ...result,
    landscapeSuggestion,
    slidesConstructorDiscoveryRequests: constructorRequests
  }, null, 2)}\n`)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  const diagnostic = client
    ? await evaluateCdp(client, `(() => {
        const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
        const latest = window.__tylinaBenchmark?.events?.at(-1)?.detail
        return {
          sidebarDataset: sidebar instanceof HTMLElement ? { ...sidebar.dataset } : null,
          thumbnailCount: document.querySelectorAll(
            '.slidesSidebarThumbnail[data-page-index]'
          ).length,
          imageCount: document.querySelectorAll(
            '.slidesSidebarPageFrame img'
          ).length,
          constructors: [...document.querySelectorAll(
            '.slidesSidebarInsertMenu button[data-slide-constructor]'
          )].map((button) => ({
            disabled: button instanceof HTMLButtonElement ? button.disabled : null,
            label: button.getAttribute('data-slide-constructor'),
            text: button.textContent?.trim() ?? ''
          })),
          insertMenu: (() => {
            const menu = document.querySelector('.slidesSidebarInsertMenu')
            return menu instanceof HTMLElement ? {
              buttonCount: menu.querySelectorAll('button').length,
              loading: menu.querySelector('.isLoading') !== null,
              text: menu.textContent?.trim() ?? ''
            } : null
          })(),
          thumbnailPixels: [...document.querySelectorAll(
            '.slidesSidebarThumbnail[data-page-index]'
          )].slice(0, 8).map((card) => {
            const frame = card.querySelector('.slidesSidebarPageFrame')
            const image = frame?.querySelector('img')
            return {
              pageIndex: card.getAttribute('data-page-index'),
              ppi: card.getAttribute('data-thumbnail-ppi'),
              rasterWidth: card.getAttribute('data-thumbnail-pixel-width'),
              rasterHeight: card.getAttribute('data-thumbnail-pixel-height'),
              displayWidth: frame instanceof HTMLElement
                ? Math.round(frame.getBoundingClientRect().width * 10) / 10
                : null,
              naturalWidth: image instanceof HTMLImageElement ? image.naturalWidth : null,
              naturalHeight: image instanceof HTMLImageElement ? image.naturalHeight : null
            }
          }),
          addSlot: document.querySelector(
            '.slidesSidebarList > .slidesSidebarAddSlot:last-child'
          ) instanceof HTMLElement,
          activeElement: document.activeElement instanceof HTMLElement ? {
            className: document.activeElement.className,
            pageIndex: document.activeElement.dataset.pageIndex ?? null,
            testId: document.activeElement.dataset.testid ?? null
          } : null,
          slidesButtons: [...document.querySelectorAll('.slidesModeButton')].map((button) => ({
            ariaPressed: button.getAttribute('aria-pressed'),
            disabled: button instanceof HTMLButtonElement ? button.disabled : null,
            connected: button.isConnected,
            chromeEnabled: button.closest('.documentChromeSurface') !== null
          })),
          landscapeSuggestionVisible: document.querySelector(
            '[data-slides-mode-suggestion]'
          ) !== null,
          selectedSourceRange: latest?.selectedSourceRange ?? null,
          filmstripLayout: (() => {
            const list = document.querySelector('.slidesSidebarList')
            const add = document.querySelector('.slidesSidebarAdd')
            const active = document.querySelector(
              '.slidesSidebarThumbnail[aria-current="page"]'
            )
            if (!(list instanceof HTMLElement) || !(add instanceof HTMLElement)) return null
            const listBounds = list.getBoundingClientRect()
            const addBounds = add.getBoundingClientRect()
            const activeBounds = active?.getBoundingClientRect()
            const hit = document.elementFromPoint(
              addBounds.left + addBounds.width / 2,
              addBounds.top + addBounds.height / 2
            )
            return {
              scrollTop: list.scrollTop,
              scrollHeight: list.scrollHeight,
              clientHeight: list.clientHeight,
              list: { top: listBounds.top, bottom: listBounds.bottom },
              add: { top: addBounds.top, bottom: addBounds.bottom },
              active: activeBounds
                ? { top: activeBounds.top, bottom: activeBounds.bottom }
                : null,
              hit: hit instanceof Element ? hit.className || hit.tagName : null
            }
          })(),
          latest: latest ? {
            compileInputVariant: latest.compileInputVariant,
            compileStatus: latest.compileStatus,
            previewSourceRevision: latest.previewSourceRevision,
            renderGeneration: latest.renderGeneration,
            sourceRevision: latest.sourceRevision
          } : null
        }
      })()`).catch(() => null)
    : null
  if (client && screenshotDirectory) {
    mkdirSync(screenshotDirectory, { recursive: true })
    const screenshot = await client.send('Page.captureScreenshot', {
      captureBeyondViewport: false,
      format: 'png',
      fromSurface: true
    }).catch(() => null)
    if (screenshot?.data) {
      writeFileSync(
        join(screenshotDirectory, `${fixture.id}-slides-failure.png`),
        Buffer.from(screenshot.data, 'base64')
      )
    }
  }
  throw new Error(
    `${message}\nDiagnostic: ${JSON.stringify(diagnostic)}\n` +
    `Electron output:\n${child.readLog()}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => undefined)
    client.close()
  }
  await child.dispose()
  const expectedPrefix = join(tmpdir(), 'tylina-electron-slides-')
  if (!temporaryRootPath.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected path: ${temporaryRootPath}`)
  }
  rmSync(temporaryRootPath, { recursive: true, force: true })
}
