import initTypstRendererWasm, {
  type InitInput,
  RenderSession,
  TypstRenderer
} from '@myriaddreamin/typst-ts-renderer'
import { patchRoot } from '@myriaddreamin/typst.ts/render/svg/patch'

import type { IncrementalSvgFrame } from '../../../shared/document-intelligence'
import { typstSvgPageGapPt } from './geometry'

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
}

export async function createIncrementalSvgDomRenderer({
  rootElement,
  wasmModule,
  renderer,
  renderWindow
}: IncrementalSvgDomRendererOptions): Promise<IncrementalSvgDomRenderer> {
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
      rebuildFromSession = false
    }: {
      replaceExistingSvg?: boolean
      rebuildFromSession?: boolean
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
      applySvgPatch(rootElement, typstRenderer.svg_data(currentSession), {
        replaceExisting: true
      })
    } else {
      try {
        const renderedSvg = typstRenderer.render_svg_diff(
          currentSession,
          currentRenderWindow.loX,
          currentRenderWindow.loY,
          currentRenderWindow.hiX,
          currentRenderWindow.hiY
        )
        applySvgPatch(rootElement, renderedSvg, {
          replaceExisting: replacesExistingSvg
        })
      } catch {
        applySvgPatch(rootElement, typstRenderer.svg_data(currentSession), {
          replaceExisting: true
        })
        recoveredFromSession = true
      }
    }
    let renderedLayout = readDecoratedSvgDocumentLayout(rootElement)
    const emptyPageIdentities = readEmptyRenderedPageIdentities(rootElement)
    const lostPageContent = !recoveredFromSession && [...emptyPageIdentities].some(
      (identity) => !knownEmptyPageIdentities.has(identity)
    )
    const lostPageStructure =
      !recoveredFromSession &&
      !doesRenderedPageLayoutMatchSession(renderedLayout, layout)
    if (lostPageContent || lostPageStructure) {
      applySvgPatch(rootElement, typstRenderer.svg_data(currentSession), {
        replaceExisting: true
      })
      recoveredFromSession = true
      renderedLayout = readDecoratedSvgDocumentLayout(rootElement)
    }
    if (
      recoveredFromSession &&
      !doesRenderedPageLayoutMatchSession(renderedLayout, layout)
    ) {
      throw new Error(createFullSvgLayoutMismatchMessage(renderedLayout, layout))
    }
    knownEmptyPageIdentities = readEmptyRenderedPageIdentities(rootElement)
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

        const payload = decodeIncrementalSvgFramePayload(frame)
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
        typstRenderer.manipulate_data(
          currentSession,
          frame.frameKind === 'new' ? 'reset' : 'merge',
          payload
        )
        const layout = readIncrementalSvgDocumentLayout(currentSession)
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
            rebuildFromSession: frame.frameKind !== 'new' && documentLayoutChanged
          }
        )
        rememberDocumentLayout(layout)
        return result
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
  { replaceExisting = false }: { replaceExisting?: boolean } = {}
): void {
  const parsedDocument = new DOMParser().parseFromString(
    escapeSvgRawTextElementsForXml(patchSvg.trim()),
    'image/svg+xml'
  )
  const nextSvg = parsedDocument.documentElement
  if (!(nextSvg instanceof SVGElement)) {
    throw new Error('Typst incremental SVG renderer did not return an SVG element')
  }

  const previousSvg = rootElement.firstElementChild
  if (previousSvg instanceof SVGElement && !replaceExisting) {
    const targetPageOrder = readTypstSvgPageIdentityOrder(nextSvg)
    removePreviousTypstSvgPageDecoration(previousSvg)
    patchRoot(previousSvg, nextSvg)
    if (!restorePatchedTypstSvgPageOrder(previousSvg, targetPageOrder)) {
      throw new Error('Typst incremental SVG patch lost a rendered page')
    }
    decorateTypstSvgPages(previousSvg)
    return
  }

  decorateTypstSvgPages(nextSvg)
  rootElement.replaceChildren(nextSvg)
}

function escapeSvgRawTextElementsForXml(svg: string): string {
  return ['style', 'script'].reduce(escapeSvgRawTextElementForXml, svg)
}

function escapeSvgRawTextElementForXml(svg: string, tagName: string): string {
  const lowerSvg = svg.toLowerCase()
  const openToken = `<${tagName}`
  const closeToken = `</${tagName}>`
  let cursor = 0
  let result = ''

  while (cursor < svg.length) {
    const openIndex = findSvgRawTextOpenIndex(lowerSvg, openToken, cursor)
    if (openIndex < 0) {
      return result + svg.slice(cursor)
    }
    const openEnd = lowerSvg.indexOf('>', openIndex + openToken.length)
    if (openEnd < 0) {
      return svg
    }

    result += svg.slice(cursor, openEnd + 1)
    if (svg[openEnd - 1] === '/') {
      cursor = openEnd + 1
      continue
    }

    const closeIndex = lowerSvg.indexOf(closeToken, openEnd + 1)
    if (closeIndex < 0) {
      return svg
    }
    const rawText = svg.slice(openEnd + 1, closeIndex)
    const escapedText = rawText
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
    result += `${escapedText}${svg.slice(
      closeIndex,
      closeIndex + closeToken.length
    )}`
    cursor = closeIndex + closeToken.length
  }

  return result
}

function findSvgRawTextOpenIndex(
  lowerSvg: string,
  openToken: string,
  start: number
): number {
  let candidate = lowerSvg.indexOf(openToken, start)
  while (candidate >= 0) {
    const boundary = lowerSvg[candidate + openToken.length]
    if (boundary === '>' || boundary === '/' || boundary === ' ' || boundary === '\t' ||
      boundary === '\r' || boundary === '\n') {
      return candidate
    }
    candidate = lowerSvg.indexOf(openToken, candidate + openToken.length)
  }
  return -1
}

function readTypstSvgPageIdentityOrder(svg: SVGElement): string[] {
  return [...svg.children]
    .filter((element) => element.classList.contains('typst-page'))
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
  const pages = [...svg.children].filter(
    (element): element is SVGElement =>
      element instanceof SVGElement && element.classList.contains('typst-page')
  )
  for (const [pageIndex, page] of pages.entries()) {
    const hasRenderedContent = [...page.querySelectorAll('*')].some((element) =>
      renderedSvgElementNames.has(element.localName.toLowerCase()) &&
      !element.hasAttribute('data-tylina-svg-page-decoration')
    )
    if (!hasRenderedContent) {
      emptyPageIdentities.add(page.getAttribute('data-tid') ?? `page:${pageIndex}`)
    }
  }
  return emptyPageIdentities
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

  if (orderedPages.length !== [...svg.children].filter(
    (element) => element.classList.contains('typst-page')
  ).length) {
    return false
  }

  svg.append(...orderedPages)
  return true
}

function decorateTypstSvgPages(svg: SVGElement): void {
  removePreviousTypstSvgPageDecoration(svg)

  const pages = [...svg.children]
    .filter((element): element is SVGElement => element instanceof SVGElement)
    .filter((element) => element.classList.contains('typst-page'))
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
  for (const element of [
    ...svg.querySelectorAll(
      '.typst-page-inner, .typst-page-outer, clipPath[data-tylina-svg-page-decoration="clip"]'
    )
  ]) {
    element.remove()
  }
}

function readDecoratedSvgDocumentLayout(
  rootElement: HTMLElement
): IncrementalSvgDocumentLayout | null {
  const svg = rootElement.firstElementChild
  if (!(svg instanceof SVGElement)) {
    return null
  }

  const pages = [...svg.querySelectorAll('.typst-page')]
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
