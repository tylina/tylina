import initTypstRendererWasm, {
  type InitInput,
  RenderSession,
  TypstRenderer
} from '@myriaddreamin/typst-ts-renderer'
import { patchRoot } from '@myriaddreamin/typst.ts/render/svg/patch'

import type { IncrementalSvgFrame } from '../../shared/document-intelligence'

const frameSeparator = ','.charCodeAt(0)
const fullRenderWindow = {
  loX: 0,
  loY: 0,
  hiX: 1e33,
  hiY: 1e33
}

let sharedRendererPromise: Promise<TypstRenderer> | null = null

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
  dispose(): void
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
  const typstRenderer = renderer ?? (await getSharedTypstRenderer(wasmModule))
  let session: RenderSession | null = typstRenderer.create_session()
  let initialized = false
  let lastSourceRevision: number | null = null
  let lastFrameKind: IncrementalSvgFrame['frameKind'] | null = null
  let lastPageCount: number | null = null
  let lastDocumentWidth: number | null = null
  let lastDocumentHeight: number | null = null
  const defaultRenderWindow = renderWindow ?? fullRenderWindow

  function renderCurrentWindow(
    currentSession: RenderSession,
    currentRenderWindow: IncrementalSvgRenderWindow,
    sourceRevision: number,
    frameKind: IncrementalSvgFrame['frameKind']
  ): IncrementalSvgDomRenderResult {
    const patchSvg = typstRenderer.render_svg_diff(
      currentSession,
      currentRenderWindow.loX,
      currentRenderWindow.loY,
      currentRenderWindow.hiX,
      currentRenderWindow.hiY
    )
    applySvgPatch(rootElement, patchSvg)

    const pages = readIncrementalSvgPages(currentSession)
    return {
      sourceRevision,
      frameKind,
      pageCount: pages.length,
      pages,
      documentSize: {
        width: currentSession.doc_width,
        height: currentSession.doc_height
      }
    }
  }

  return {
    async applyFrame(frame, frameRenderWindow = defaultRenderWindow) {
      if (!session) {
        session = typstRenderer.create_session()
        initialized = false
        lastSourceRevision = null
        lastFrameKind = null
      }

      const payload = decodeIncrementalSvgFramePayload(frame)
      if (frame.frameKind === 'new') {
        typstRenderer.reset(session)
        rootElement.replaceChildren()
        initialized = false
        lastSourceRevision = null
        lastFrameKind = null
        lastPageCount = null
        lastDocumentWidth = null
        lastDocumentHeight = null
      } else if (!initialized) {
        throw new Error('Cannot apply diff-v1 SVG frame before a new frame')
      }

      typstRenderer.manipulate_data(session, 'merge', payload)
      const documentLayoutChanged = hasDocumentLayoutChanged(session)
      const frameRenderWindowForCurrentDocument = documentLayoutChanged
        ? fullRenderWindow
        : frameRenderWindow
      initialized = true
      lastSourceRevision = frame.sourceRevision
      lastFrameKind = frame.frameKind

      const result = renderCurrentWindow(
        session,
        frameRenderWindowForCurrentDocument,
        frame.sourceRevision,
        frame.frameKind
      )
      rememberDocumentLayout(session)
      return result
    },

    async renderWindow(windowRenderWindow = defaultRenderWindow) {
      if (!session || !initialized || lastSourceRevision === null || !lastFrameKind) {
        throw new Error('Cannot render an incremental SVG viewport before a new frame')
      }

      return renderCurrentWindow(
        session,
        windowRenderWindow,
        lastSourceRevision,
        lastFrameKind
      )
    },

    dispose() {
      if (session) {
        session.free()
        session = null
      }
      rootElement.replaceChildren()
      initialized = false
      lastSourceRevision = null
      lastFrameKind = null
      lastPageCount = null
      lastDocumentWidth = null
      lastDocumentHeight = null
    }
  }

  function hasDocumentLayoutChanged(currentSession: RenderSession): boolean {
    return (
      lastPageCount !== null &&
      (lastPageCount !== currentSession.pages_info.page_count ||
        lastDocumentWidth !== currentSession.doc_width ||
        lastDocumentHeight !== currentSession.doc_height)
    )
  }

  function rememberDocumentLayout(currentSession: RenderSession): void {
    lastPageCount = currentSession.pages_info.page_count
    lastDocumentWidth = currentSession.doc_width
    lastDocumentHeight = currentSession.doc_height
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

async function getSharedTypstRenderer(
  wasmModule: InitInput | null | undefined
): Promise<TypstRenderer> {
  sharedRendererPromise ??= (async () => {
    if (wasmModule === null) {
      await initTypstRendererWasm()
    } else {
      await initTypstRendererWasm({
        module_or_path: wasmModule ?? (await resolveBrowserRendererWasmUrl())
      })
    }

    return new TypstRenderer()
  })()

  return sharedRendererPromise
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

function applySvgPatch(rootElement: HTMLElement, patchSvg: string): void {
  const template = document.createElement('template')
  template.innerHTML = patchSvg.trim()
  const nextSvg = template.content.firstElementChild
  if (!(nextSvg instanceof SVGElement)) {
    throw new Error('Typst incremental SVG renderer did not return an SVG element')
  }

  const previousSvg = rootElement.firstElementChild
  if (previousSvg instanceof SVGElement) {
    patchRoot(previousSvg, nextSvg)
    return
  }

  rootElement.replaceChildren(nextSvg)
}

function readIncrementalSvgPages(session: RenderSession): IncrementalSvgPageInfo[] {
  const pagesInfo = session.pages_info
  const pages: IncrementalSvgPageInfo[] = []
  let yOffset = 0

  for (let pageIndex = 0; pageIndex < pagesInfo.page_count; pageIndex += 1) {
    const page = pagesInfo.page(pageIndex)
    pages.push({
      pageIndex,
      pageSize: {
        width: page.width_pt,
        height: page.height_pt
      },
      pageOffset: {
        x: 0,
        y: yOffset
      }
    })
    yOffset += page.height_pt
  }

  return pages
}
