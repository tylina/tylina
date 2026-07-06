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
  releaseSession?: boolean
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
  let operationTail: Promise<void> = Promise.resolve()
  let disposed = false
  const defaultRenderWindow = renderWindow ?? fullRenderWindow

  function renderCurrentWindow(
    currentSession: RenderSession,
    currentRenderWindow: IncrementalSvgRenderWindow,
    sourceRevision: number,
    frameKind: IncrementalSvgFrame['frameKind'],
    layout: IncrementalSvgDocumentLayout,
    { replaceExistingSvg = false }: { replaceExistingSvg?: boolean } = {}
  ): IncrementalSvgDomRenderResult {
    const patchSvg = typstRenderer.render_svg_diff(
      currentSession,
      currentRenderWindow.loX,
      currentRenderWindow.loY,
      currentRenderWindow.hiX,
      currentRenderWindow.hiY
    )
    applySvgPatch(rootElement, patchSvg, { replaceExisting: replaceExistingSvg })

    return {
      sourceRevision,
      frameKind,
      pageCount: layout.pageCount,
      pages: layout.pages,
      documentSize: layout.documentSize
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
        }

        const payload = decodeIncrementalSvgFramePayload(frame)
        if (frame.frameKind === 'new') {
          initialized = false
          lastSourceRevision = null
          lastFrameKind = null
          lastPageCount = null
          lastDocumentWidth = null
          lastDocumentHeight = null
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
          { replaceExistingSvg: frame.frameKind === 'new' }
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
        if (options.releaseSession ?? true) {
          freeRenderSession(sessionToFree)
        }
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
  const template = document.createElement('template')
  template.innerHTML = patchSvg.trim()
  const nextSvg = template.content.firstElementChild
  if (!(nextSvg instanceof SVGElement)) {
    throw new Error('Typst incremental SVG renderer did not return an SVG element')
  }

  const previousSvg = rootElement.firstElementChild
  if (previousSvg instanceof SVGElement && !replaceExisting) {
    patchRoot(previousSvg, nextSvg)
    return
  }

  rootElement.replaceChildren(nextSvg)
}

function readIncrementalSvgDocumentLayout(session: RenderSession): IncrementalSvgDocumentLayout {
  const pagesInfo = session.pages_info
  const pages: IncrementalSvgPageInfo[] = []
  let yOffset = 0

  try {
    for (let pageIndex = 0; pageIndex < pagesInfo.page_count; pageIndex += 1) {
      const page = pagesInfo.page(pageIndex)
      try {
        const pageHeight = page.height_pt
        pages.push({
          pageIndex,
          pageSize: {
            width: page.width_pt,
            height: pageHeight
          },
          pageOffset: {
            x: 0,
            y: yOffset
          }
        })
        yOffset += pageHeight
      } finally {
        page.free?.()
      }
    }
  } finally {
    pagesInfo.free?.()
  }

  return {
    pageCount: pages.length,
    pages,
    documentSize: {
      width: session.doc_width,
      height: session.doc_height
    }
  }
}
