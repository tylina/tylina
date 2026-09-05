import initTypstRendererWasm, {
  type InitInput,
  RenderSession,
  TypstRenderer
} from '@myriaddreamin/typst-ts-renderer'
import { patchRoot } from '@myriaddreamin/typst.ts/render/svg/patch'

import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'
import { typstSvgPageGapPt } from './geometry'
import {
  captureTypstSvgDefinitionSnapshot,
  parseTypstSvg,
  synchronizeTypstSvgDefinitions
} from './typst-svg-dom'
import {
  createIncrementalSvgFramePerformanceRecorder,
  measureIncrementalSvgPhase,
  type IncrementalSvgDomPerformanceObserver,
  type IncrementalSvgFramePerformanceRecorder
} from './incremental-svg-performance'
import {
  scopeTypstSvgStyles,
  typstSvgStyleScopeClass
} from './typst-svg-style-scope'
import {
  encodeIncrementalSvgThumbnail,
  renderIncrementalSvgThumbnailToCanvas,
  type IncrementalSvgThumbnailPage,
  type IncrementalSvgThumbnailRequest
} from './incremental-svg-thumbnail-renderer'

export type {
  IncrementalSvgThumbnailPage,
  IncrementalSvgThumbnailRequest
} from './incremental-svg-thumbnail-renderer'

const frameSeparator = ','.charCodeAt(0)
const fullRenderWindow = {
  loX: 0,
  loY: 0,
  hiX: 1e33,
  hiY: 1e33
}
const typstSvgInnerRectUnit = 100

let sharedRendererWasmInitPromise: Promise<void> | null = null

export interface IncrementalSvgPageInfo {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pageOffset: {
    x: number
    y: number
  }
}

export interface IncrementalSvgDomRenderResult {
  sourceRevision: number
  frameKind: IncrementalSvgFrame['frameKind']
  pageCount: number
  pages: IncrementalSvgPageInfo[]
  documentSize: {
    width: number
    height: number
  }
}

interface IncrementalSvgDocumentLayout {
  pageCount: number
  pages: IncrementalSvgPageInfo[]
  documentSize: {
    width: number
    height: number
  }
}

export interface IncrementalSvgRenderWindow {
  loX: number
  loY: number
  hiX: number
  hiY: number
}

export interface IncrementalSvgViewport {
  scrollLeft: number
  scrollTop: number
  clientWidth: number
  clientHeight: number
}

export interface IncrementalSvgRenderWindowForViewportInput {
  viewport: IncrementalSvgViewport
  documentSize: {
    width: number
    height: number
  }
  renderedClientWidth: number
  overscanPx?: number
}

export interface IncrementalSvgDomRenderer {
  applyFrame(
    frame: IncrementalSvgFrame,
    renderWindow?: IncrementalSvgRenderWindow
  ): Promise<IncrementalSvgDomRenderResult>
  renderWindow(
    renderWindow?: IncrementalSvgRenderWindow
  ): Promise<IncrementalSvgDomRenderResult>
  renderThumbnailPage(
    request: IncrementalSvgThumbnailRequest
  ): Promise<IncrementalSvgThumbnailPage | null>
  dispose(options?: IncrementalSvgDomRendererDisposeOptions): void
}

export interface IncrementalSvgDomRendererDisposeOptions {
  clearRoot?: boolean
}

export interface IncrementalSvgDomRendererOptions {
  rootElement: HTMLElement
  wasmModule?: InitInput | null | undefined
  renderer?: TypstRenderer
  renderWindow?: IncrementalSvgRenderWindow
  performanceObserver?: IncrementalSvgDomPerformanceObserver
}

export async function createIncrementalSvgDomRenderer({
  rootElement,
  wasmModule,
  renderer,
  renderWindow,
  performanceObserver
}: IncrementalSvgDomRendererOptions): Promise<IncrementalSvgDomRenderer> {
  rootElement.classList.add(typstSvgStyleScopeClass)
  const typstRenderer = renderer ?? (await createBrowserTypstRenderer(wasmModule))
  let session: RenderSession | null = typstRenderer.create_session()
  let initialized = false
  let lastSourceRevision: number | null = null
  let lastFrameKind: IncrementalSvgFrame['frameKind'] | null = null
  let lastPageCount: number | null = null
  let lastDocumentWidth: number | null = null
  let lastDocumentHeight: number | null = null
  let knownEmptyPageIdentities = new Set<string>()
  let operationTail: Promise<void> = Promise.resolve()
  let disposed = false
  const defaultRenderWindow = renderWindow ?? fullRenderWindow

  function renderCurrentWindow(
    currentSession: RenderSession,
    currentRenderWindow: IncrementalSvgRenderWindow,
    sourceRevision: number,
    frameKind: IncrementalSvgFrame['frameKind'],
    layout: IncrementalSvgDocumentLayout,
    {
      replaceExistingSvg = false,
      rebuildFromSession = false,
      performanceRecorder = null
    }: {
      replaceExistingSvg?: boolean
      rebuildFromSession?: boolean
      performanceRecorder?: IncrementalSvgFramePerformanceRecorder | null
    } = {}
  ): IncrementalSvgDomRenderResult {
    if (layout.pageCount === 0) {
      replaceWithEmptySvgDocument(rootElement)
      knownEmptyPageIdentities = new Set()
      return {
        sourceRevision,
        frameKind,
        pageCount: 0,
        pages: [],
        documentSize: layout.documentSize
      }
    }

    const replacesExistingSvg = replaceExistingSvg || rebuildFromSession
    let recoveredFromSession = rebuildFromSession
    if (rebuildFromSession) {
      measureIncrementalSvgPhase(performanceRecorder, 'recover-svg', () => {
        applySvgPatch(rootElement, typstRenderer.svg_data(currentSession), {
          replaceExisting: true,
          performanceRecorder
        })
      })
    } else {
      try {
        const renderedSvg = measureIncrementalSvgPhase(
          performanceRecorder,
          'render-svg',
          () => typstRenderer.render_svg_diff(
            currentSession,
            currentRenderWindow.loX,
            currentRenderWindow.loY,
            currentRenderWindow.hiX,
            currentRenderWindow.hiY
          )
        )
        applySvgPatch(rootElement, renderedSvg, {
          replaceExisting: replacesExistingSvg,
          performanceRecorder
        })
      } catch {
        measureIncrementalSvgPhase(performanceRecorder, 'recover-svg', () => {
          applySvgPatch(rootElement, typstRenderer.svg_data(currentSession), {
            replaceExisting: true,
            performanceRecorder
          })
        })
        recoveredFromSession = true
      }
    }
    let renderedLayout = measureIncrementalSvgPhase(
      performanceRecorder,
      'read-rendered-layout',
      () => readDecoratedSvgDocumentLayout(rootElement)
    )
    const emptyPageIdentities = measureIncrementalSvgPhase(
      performanceRecorder,
      'verify-page-content',
      () => readEmptyRenderedPageIdentities(rootElement)
    )
    let fullSessionSvg: string | null = null
    const lostPageContent = !recoveredFromSession && [...emptyPageIdentities].some(
      (identity) => !knownEmptyPageIdentities.has(identity)
    )
    const lostPageStructure =
      !recoveredFromSession &&
      !doesRenderedPageLayoutMatchSession(renderedLayout, layout)
    let finalEmptyPageIdentities = emptyPageIdentities
    if (lostPageContent || lostPageStructure) {
      measureIncrementalSvgPhase(performanceRecorder, 'recover-svg', () => {
        fullSessionSvg ??= typstRenderer.svg_data(currentSession)
        applySvgPatch(rootElement, fullSessionSvg, {
          replaceExisting: true,
          performanceRecorder
        })
        renderedLayout = readDecoratedSvgDocumentLayout(rootElement)
      })
      finalEmptyPageIdentities = measureIncrementalSvgPhase(
        performanceRecorder,
        'verify-page-content',
        () => readEmptyRenderedPageIdentities(rootElement)
      )
      recoveredFromSession = true
    }
    if (
      recoveredFromSession &&
      !doesRenderedPageLayoutMatchSession(renderedLayout, layout)
    ) {
      throw new Error(createFullSvgLayoutMismatchMessage(renderedLayout, layout))
    }
    knownEmptyPageIdentities = finalEmptyPageIdentities
    renderedLayout ??= layout

    return {
      sourceRevision,
      frameKind,
      pageCount: renderedLayout.pageCount,
      pages: renderedLayout.pages,
      documentSize: renderedLayout.documentSize
    }
  }

  return {
    applyFrame(frame, frameRenderWindow = defaultRenderWindow) {
      return enqueueRendererOperation(() => {
        const performanceRecorder = createIncrementalSvgFramePerformanceRecorder(
          performanceObserver,
          frame
        )
        try {
          if (disposed) {
            throw new Error('Cannot apply an incremental SVG frame after disposal')
          }

          if (!session) {
            session = typstRenderer.create_session()
            initialized = false
            lastSourceRevision = null
            lastFrameKind = null
            lastPageCount = null
            lastDocumentWidth = null
            lastDocumentHeight = null
            knownEmptyPageIdentities = new Set()
          }

          const payload = measureIncrementalSvgPhase(
            performanceRecorder,
            'decode-frame',
            () => decodeIncrementalSvgFramePayload(frame)
          )
          if (frame.frameKind === 'new') {
            initialized = false
            lastSourceRevision = null
            lastFrameKind = null
            lastPageCount = null
            lastDocumentWidth = null
            lastDocumentHeight = null
            knownEmptyPageIdentities = new Set()
          } else if (!session || !initialized) {
            throw new Error('Cannot apply diff-v1 SVG frame before a new frame')
          }

          const currentSession = session
          measureIncrementalSvgPhase(performanceRecorder, 'merge-frame', () => {
            typstRenderer.manipulate_data(
              currentSession,
              frame.frameKind === 'new' ? 'reset' : 'merge',
              payload
            )
          })
          const layout = measureIncrementalSvgPhase(
            performanceRecorder,
            'read-session-layout',
            () => readIncrementalSvgDocumentLayout(currentSession)
          )
          const documentLayoutChanged = hasDocumentLayoutChanged(layout)
          const frameRenderWindowForCurrentDocument = documentLayoutChanged
            ? fullRenderWindow
            : frameRenderWindow
          initialized = true
          lastSourceRevision = frame.sourceRevision
          lastFrameKind = frame.frameKind
          const result = renderCurrentWindow(
            currentSession,
            frameRenderWindowForCurrentDocument,
            frame.sourceRevision,
            frame.frameKind,
            layout,
            {
              replaceExistingSvg: frame.frameKind === 'new',
              rebuildFromSession: frame.frameKind !== 'new' && documentLayoutChanged,
              performanceRecorder
            }
          )
          rememberDocumentLayout(layout)
          return result
        } finally {
          performanceRecorder?.finish()
        }
      })
    },

    renderWindow(windowRenderWindow = defaultRenderWindow) {
      return enqueueRendererOperation(() => {
        if (disposed) {
          throw new Error('Cannot render an incremental SVG viewport after disposal')
        }

        if (!session || !initialized || lastSourceRevision === null || !lastFrameKind) {
          throw new Error('Cannot render an incremental SVG viewport before a new frame')
        }

        return renderCurrentWindow(
          session,
          windowRenderWindow,
          lastSourceRevision,
          lastFrameKind,
          readIncrementalSvgDocumentLayout(session)
        )
      })
    },

    async renderThumbnailPage({ sourceRevision, pageIndex, pixelPerPt }) {
      const rendered = await enqueueRendererOperation(async () => {
        if (
          disposed || !session || !initialized ||
          lastSourceRevision !== sourceRevision || !Number.isInteger(pageIndex) ||
          pageIndex < 0 || !Number.isFinite(pixelPerPt) || pixelPerPt <= 0
        ) return null

        return renderIncrementalSvgThumbnailToCanvas({
          pageIndex,
          pixelPerPt,
          renderer: typstRenderer,
          session
        })
      })
      if (!rendered) return null
      return encodeIncrementalSvgThumbnail({
        pageIndex,
        prepared: rendered,
        sourceRevision
      })
    },

    dispose(options = {}) {
      disposed = true
      if (session) {
        const sessionToFree = session
        session = null
        freeRenderSession(sessionToFree)
      }
      if (options.clearRoot ?? true) {
        rootElement.replaceChildren()
      }
      initialized = false
      lastSourceRevision = null
      lastFrameKind = null
      lastPageCount = null
      lastDocumentWidth = null
      lastDocumentHeight = null
      knownEmptyPageIdentities = new Set()
    }
  }

  function hasDocumentLayoutChanged(layout: IncrementalSvgDocumentLayout): boolean {
    return (
      lastPageCount !== null &&
      (lastPageCount !== layout.pageCount ||
        lastDocumentWidth !== layout.documentSize.width ||
        lastDocumentHeight !== layout.documentSize.height)
    )
  }

  function rememberDocumentLayout(layout: IncrementalSvgDocumentLayout): void {
    lastPageCount = layout.pageCount
    lastDocumentWidth = layout.documentSize.width
    lastDocumentHeight = layout.documentSize.height
  }

  function enqueueRendererOperation<T>(operation: () => T): Promise<T> {
    const nextOperation = operationTail
      .catch(() => undefined)
      .then(async () => {
        await Promise.resolve()
        return operation()
      })

    operationTail = nextOperation.then(
      () => undefined,
      () => undefined
    )

    return nextOperation
  }
}

function replaceWithEmptySvgDocument(rootElement: HTMLElement): void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('width', '1')
  svg.setAttribute('height', '1')
  svg.setAttribute('viewBox', '0 0 1 1')
  svg.setAttribute('data-width', '1')
  svg.setAttribute('data-height', '1')
  rootElement.replaceChildren(svg)
}

function doesRenderedPageLayoutMatchSession(
  renderedLayout: IncrementalSvgDocumentLayout | null,
  sessionLayout: IncrementalSvgDocumentLayout
): boolean {
  if (!renderedLayout || renderedLayout.pageCount !== sessionLayout.pageCount) {
    return false
  }

  return renderedLayout.pages.every((page, index) => {
    const sessionPage = sessionLayout.pages[index]
    return Boolean(
      sessionPage &&
      page.pageIndex === sessionPage.pageIndex &&
      page.pageSize.width === createTypstSvgPageDimension(sessionPage.pageSize.width) &&
      page.pageSize.height === createTypstSvgPageDimension(sessionPage.pageSize.height)
    )
  })
}

function createTypstSvgPageDimension(value: number): number {
  return Math.max(1, Math.ceil(value))
}

function createFullSvgLayoutMismatchMessage(
  renderedLayout: IncrementalSvgDocumentLayout | null,
  sessionLayout: IncrementalSvgDocumentLayout
): string {
  const formatPages = (layout: IncrementalSvgDocumentLayout | null): string =>
    layout
      ? `${layout.pageCount} [${layout.pages.map((page) =>
          `${page.pageSize.width}x${page.pageSize.height}`
        ).join(', ')}]`
      : 'unreadable'
  return 'Full Typst SVG does not match the render session page layout: ' +
    `rendered ${formatPages(renderedLayout)}, session ${formatPages(sessionLayout)}`
}

function freeRenderSession(session: RenderSession): void {
  try {
    session.free()
  } catch (error) {
    console.warn('Failed to free typst.ts render session after renderer disposal', error)
  }
}

export function createIncrementalSvgRenderWindowForViewport({
  viewport,
  documentSize,
  renderedClientWidth,
  overscanPx = 0
}: IncrementalSvgRenderWindowForViewportInput): IncrementalSvgRenderWindow {
  if (
    documentSize.width <= 0 ||
    documentSize.height <= 0 ||
    renderedClientWidth <= 0 ||
    viewport.clientWidth <= 0 ||
    viewport.clientHeight <= 0
  ) {
    return {
      loX: 0,
      loY: 0,
      hiX: Math.max(0, documentSize.width),
      hiY: Math.max(0, documentSize.height)
    }
  }

  const scale = documentSize.width / renderedClientWidth
  const overscan = Math.max(0, overscanPx)

  return {
    loX: clampRenderWindowCoordinate((viewport.scrollLeft - overscan) * scale, 0, documentSize.width),
    loY: clampRenderWindowCoordinate((viewport.scrollTop - overscan) * scale, 0, documentSize.height),
    hiX: clampRenderWindowCoordinate(
      (viewport.scrollLeft + viewport.clientWidth + overscan) * scale,
      0,
      documentSize.width
    ),
    hiY: clampRenderWindowCoordinate(
      (viewport.scrollTop + viewport.clientHeight + overscan) * scale,
      0,
      documentSize.height
    )
  }
}

async function createBrowserTypstRenderer(
  wasmModule: InitInput | null | undefined
): Promise<TypstRenderer> {
  sharedRendererWasmInitPromise ??= (async () => {
    if (wasmModule === null) {
      await initTypstRendererWasm()
    } else {
      await initTypstRendererWasm({
        module_or_path: wasmModule ?? (await resolveBrowserRendererWasmUrl())
      })
    }
  })()

  await sharedRendererWasmInitPromise
  return new TypstRenderer()
}

async function resolveBrowserRendererWasmUrl(): Promise<string> {
  const module = await import('@myriaddreamin/typst-ts-renderer/wasm?url')
  return module.default
}

function decodeIncrementalSvgFramePayload(frame: IncrementalSvgFrame): Uint8Array {
  const bytes = decodeBase64Bytes(frame.frameBase64)
  if (bytes.byteLength !== frame.byteLength) {
    throw new Error(
      `Incremental SVG frame byte length mismatch: expected ${frame.byteLength}, got ${bytes.byteLength}`
    )
  }

  const separatorIndex = bytes.indexOf(frameSeparator)
  if (separatorIndex <= 0) {
    throw new Error('Incremental SVG frame is missing its protocol prefix')
  }

  const prefix = new TextDecoder().decode(bytes.slice(0, separatorIndex))
  if (prefix !== frame.frameKind) {
    throw new Error(
      `Incremental SVG frame kind mismatch: metadata says ${frame.frameKind}, bytes say ${prefix}`
    )
  }

  return bytes.slice(separatorIndex + 1)
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function clampRenderWindowCoordinate(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function applySvgPatch(
  rootElement: HTMLElement,
  patchSvg: string,
  {
    replaceExisting = false,
    performanceRecorder = null
  }: {
    replaceExisting?: boolean
    performanceRecorder?: IncrementalSvgFramePerformanceRecorder | null
  } = {}
): void {
  const nextSvg = measureIncrementalSvgPhase(
    performanceRecorder,
    'parse-svg',
    () => parseTypstSvg(patchSvg)
  )
  scopeTypstSvgStyles(nextSvg)
  const definitionSnapshot = captureTypstSvgDefinitionSnapshot(nextSvg)

  const previousSvg = rootElement.firstElementChild
  if (previousSvg instanceof SVGElement && !replaceExisting) {
    const targetPageOrder = readTypstSvgPageIdentityOrder(nextSvg)
    measureIncrementalSvgPhase(performanceRecorder, 'patch-svg-dom', () => {
      removePreviousTypstSvgPageDecoration(previousSvg)
      patchRoot(previousSvg, nextSvg)
      if (!restorePatchedTypstSvgPageOrder(previousSvg, targetPageOrder)) {
        throw new Error('Typst incremental SVG patch lost a rendered page')
      }
    })
    measureIncrementalSvgPhase(
      performanceRecorder,
      'decorate-pages',
      () => decorateTypstSvgPages(previousSvg)
    )
    if (definitionSnapshot.some((group) => group.childElementCount > 0)) {
      measureIncrementalSvgPhase(
        performanceRecorder,
        'synchronize-local-definitions',
        () => synchronizeTypstSvgDefinitions(previousSvg, definitionSnapshot)
      )
    }
    return
  }

  measureIncrementalSvgPhase(performanceRecorder, 'decorate-pages', () => {
    decorateTypstSvgPages(nextSvg)
  })
  measureIncrementalSvgPhase(performanceRecorder, 'patch-svg-dom', () => {
    rootElement.replaceChildren(nextSvg)
  })
}

function readTypstSvgPageIdentityOrder(svg: SVGElement): string[] {
  return readDirectTypstSvgPages(svg)
    .map((element) => element.getAttribute('data-tid'))
    .filter((identity): identity is string => Boolean(identity))
}

const renderedSvgElementNames = new Set([
  'circle',
  'ellipse',
  'foreignobject',
  'image',
  'line',
  'path',
  'polygon',
  'polyline',
  'rect',
  'text',
  'use'
])

function readEmptyRenderedPageIdentities(rootElement: HTMLElement): Set<string> {
  const svg = rootElement.firstElementChild
  if (!(svg instanceof SVGElement)) {
    return new Set()
  }

  const emptyPageIdentities = new Set<string>()
  const pages = readDirectTypstSvgPages(svg)
  for (const [pageIndex, page] of pages.entries()) {
    const hasRenderedContent = hasRenderedSvgContent(page)
    if (!hasRenderedContent) {
      emptyPageIdentities.add(page.getAttribute('data-tid') ?? `page:${pageIndex}`)
    }
  }
  return emptyPageIdentities
}

function hasRenderedSvgContent(root: SVGElement): boolean {
  const pendingElements: Element[] = []
  for (let child = root.lastElementChild; child; child = child.previousElementSibling) {
    pendingElements.push(child)
  }

  while (pendingElements.length > 0) {
    const element = pendingElements.pop()
    if (!element) continue
    if (renderedSvgElementNames.has(element.localName.toLowerCase())) {
      return true
    }
    for (
      let child = element.lastElementChild;
      child;
      child = child.previousElementSibling
    ) {
      pendingElements.push(child)
    }
  }
  return false
}

export function restorePatchedTypstSvgPageOrder(
  svg: SVGElement,
  targetPageOrder: string[]
): boolean {
  if (targetPageOrder.length === 0) {
    return true
  }

  const pagesByIdentity = new Map<string, SVGElement[]>()
  for (const element of [...svg.children]) {
    if (!(element instanceof SVGElement) || !element.classList.contains('typst-page')) {
      continue
    }
    const identity = element.getAttribute('data-tid')
    if (!identity) {
      continue
    }
    const pages = pagesByIdentity.get(identity) ?? []
    pages.push(element)
    pagesByIdentity.set(identity, pages)
  }

  const orderedPages: SVGElement[] = []
  for (const identity of targetPageOrder) {
    const page = pagesByIdentity.get(identity)?.shift()
    if (!page) {
      return false
    }
    orderedPages.push(page)
  }

  if (orderedPages.length !== readDirectTypstSvgPages(svg).length) {
    return false
  }

  const trailingChildren = [...svg.children].slice(-orderedPages.length)
  if (orderedPages.every((page, index) => page === trailingChildren[index])) {
    return true
  }

  svg.append(...orderedPages)
  return true
}

function decorateTypstSvgPages(svg: SVGElement): void {
  removePreviousTypstSvgPageDecoration(svg)

  const pages = readDirectTypstSvgPages(svg)
    .map((element, index) => {
      const width = parseFiniteSvgNumber(element.getAttribute('data-page-width'))
      const height = parseFiniteSvgNumber(element.getAttribute('data-page-height'))
      return width && height ? { element, index, width, height } : null
    })
    .filter((page): page is {
      element: SVGElement
      index: number
      width: number
      height: number
    } => page !== null)

  if (pages.length === 0) {
    return
  }

  const documentWidth = Math.max(...pages.map((page) => page.width), 1)
  let documentHeight = 0
  const firstPageElement = pages[0].element
  let firstBackground: SVGRectElement | null = null

  for (const [pageOrderIndex, page] of pages.entries()) {
    const x = (documentWidth - page.width) / 2
    const y = documentHeight + (pageOrderIndex === 0 ? 0 : typstSvgPageGapPt)
    const translate = `translate(${formatSvgNumber(x)}, ${formatSvgNumber(y)})`

    const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    background.setAttribute('class', 'typst-page-inner')
    background.setAttribute('data-page-number', String(page.index))
    background.setAttribute('data-page-width', formatSvgNumber(page.width))
    background.setAttribute('data-page-height', formatSvgNumber(page.height))
    background.setAttribute('width', formatSvgNumber(Math.floor(page.width * typstSvgInnerRectUnit)))
    background.setAttribute('height', formatSvgNumber(Math.floor(page.height * typstSvgInnerRectUnit)))
    background.setAttribute('x', '0')
    background.setAttribute('y', '0')
    background.setAttribute('transform', `${translate} scale(0.01)`)
    background.setAttribute('fill', 'white')
    svg.insertBefore(background, firstPageElement)
    firstBackground ??= background

    const clipPath = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath')
    const clipRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    clipRect.setAttribute('x', '0')
    clipRect.setAttribute('y', '0')
    clipRect.setAttribute('width', formatSvgNumber(page.width))
    clipRect.setAttribute('height', formatSvgNumber(page.height))
    const clipId = `typst-page-clip-${page.index}`
    clipPath.setAttribute('id', clipId)
    clipPath.setAttribute('data-tylina-svg-page-decoration', 'clip')
    clipPath.appendChild(clipRect)
    svg.insertBefore(clipPath, firstPageElement)

    page.element.setAttribute('transform', translate)
    page.element.setAttribute('data-x', formatSvgNumber(x))
    page.element.setAttribute('data-y', formatSvgNumber(y))
    page.element.setAttribute('data-page-number', String(page.index))
    page.element.setAttribute('clip-path', `url(#${clipId})`)

    documentHeight = y + page.height
  }

  if (firstBackground) {
    const outerRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    outerRect.setAttribute('class', 'typst-page-outer')
    outerRect.setAttribute('data-page-width', formatSvgNumber(documentWidth))
    outerRect.setAttribute('data-page-height', formatSvgNumber(Math.ceil(documentHeight)))
    outerRect.setAttribute('width', formatSvgNumber(documentWidth))
    outerRect.setAttribute('height', formatSvgNumber(Math.ceil(documentHeight)))
    outerRect.setAttribute('x', '0')
    outerRect.setAttribute('y', '0')
    outerRect.setAttribute('fill', 'none')
    svg.insertBefore(outerRect, firstBackground)
  }

  svg.setAttribute('viewBox', `0 0 ${formatSvgNumber(documentWidth)} ${formatSvgNumber(documentHeight)}`)
  svg.setAttribute('width', formatSvgNumber(Math.ceil(documentWidth)))
  svg.setAttribute('height', formatSvgNumber(Math.ceil(documentHeight)))
  svg.setAttribute('data-width', formatSvgNumber(documentWidth))
  svg.setAttribute('data-height', formatSvgNumber(documentHeight))
}

function removePreviousTypstSvgPageDecoration(svg: SVGElement): void {
  for (const element of [...svg.children]) {
    const isPageRect =
      element.classList.contains('typst-page-inner') ||
      element.classList.contains('typst-page-outer')
    const isPageClip =
      element.localName === 'clipPath' &&
      element.getAttribute('data-tylina-svg-page-decoration') === 'clip'
    if (isPageRect || isPageClip) element.remove()
  }
}

function readDecoratedSvgDocumentLayout(
  rootElement: HTMLElement
): IncrementalSvgDocumentLayout | null {
  const svg = rootElement.firstElementChild
  if (!(svg instanceof SVGElement)) {
    return null
  }

  const pages = readDirectTypstSvgPages(svg)
    .map((element, pageOrderIndex): IncrementalSvgPageInfo | null => {
      if (!(element instanceof SVGElement)) {
        return null
      }

      const pageIndex = Number.parseInt(
        element.getAttribute('data-page-number') ?? String(pageOrderIndex),
        10
      )
      const width = parseFiniteSvgNumber(element.getAttribute('data-page-width'))
      const height = parseFiniteSvgNumber(element.getAttribute('data-page-height'))
      const x = parseFiniteSvgCoordinate(element.getAttribute('data-x'))
      const y = parseFiniteSvgCoordinate(element.getAttribute('data-y'))

      if (
        !Number.isInteger(pageIndex) ||
        width === null ||
        height === null ||
        x === null ||
        y === null
      ) {
        return null
      }

      return {
        pageIndex,
        pageSize: { width, height },
        pageOffset: { x, y }
      }
    })
    .filter((page): page is IncrementalSvgPageInfo => page !== null)

  if (pages.length === 0) {
    return null
  }

  const documentWidth =
    parseFiniteSvgNumber(svg.getAttribute('data-width')) ??
    Math.max(...pages.map((page) => page.pageOffset.x + page.pageSize.width), 1)
  const documentHeight =
    parseFiniteSvgNumber(svg.getAttribute('data-height')) ??
    Math.max(...pages.map((page) => page.pageOffset.y + page.pageSize.height), 1)

  return {
    pageCount: pages.length,
    pages,
    documentSize: {
      width: documentWidth,
      height: documentHeight
    }
  }
}

function readDirectTypstSvgPages(svg: SVGElement): SVGElement[] {
  return [...svg.children].filter(
    (element): element is SVGElement =>
      element instanceof SVGElement && element.classList.contains('typst-page')
  )
}

function parseFiniteSvgNumber(value: string | null): number | null {
  if (!value) {
    return null
  }
  const number = Number.parseFloat(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

function parseFiniteSvgCoordinate(value: string | null): number | null {
  if (!value) {
    return null
  }

  const number = Number.parseFloat(value)
  return Number.isFinite(number) ? number : null
}

function formatSvgNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))
}

function readIncrementalSvgDocumentLayout(session: RenderSession): IncrementalSvgDocumentLayout {
  const pagesInfo = session.pages_info
  const pageSizes: Array<{ pageIndex: number; width: number; height: number }> = []

  try {
    for (let pageIndex = 0; pageIndex < pagesInfo.page_count; pageIndex += 1) {
      const page = pagesInfo.page(pageIndex)
      try {
        pageSizes.push({
          pageIndex,
          width: page.width_pt,
          height: page.height_pt
        })
      } finally {
        page.free?.()
      }
    }
  } finally {
    pagesInfo.free?.()
  }

  const documentWidth = pageSizes.length > 0
    ? Math.max(...pageSizes.map((page) => page.width), 1)
    : Math.max(session.doc_width, 1)
  let documentHeight = 0
  const pages = pageSizes.map((page, pageOrderIndex): IncrementalSvgPageInfo => {
    const x = (documentWidth - page.width) / 2
    const y = documentHeight + (pageOrderIndex === 0 ? 0 : typstSvgPageGapPt)
    documentHeight = y + page.height

    return {
      pageIndex: page.pageIndex,
      pageSize: {
        width: page.width,
        height: page.height
      },
      pageOffset: { x, y }
    }
  })

  return {
    pageCount: pages.length,
    pages,
    documentSize: {
      width: documentWidth,
      height: Math.max(session.doc_height, documentHeight)
    }
  }
}
