import initTypstRendererWasm, {
  type InitInput,
  RenderPageImageOptions,
  type RenderSession,
  TypstRenderer
} from '@myriaddreamin/typst-ts-renderer'

import type { IncrementalSvgFrame } from '../../shared/document-intelligence'

const frameSeparator = ','.charCodeAt(0)
const pageGapPx = 8
const minPixelPerPt = 0.5
const maxPixelPerPt = 4

let sharedRendererWasmInitPromise: Promise<void> | null = null

export interface IncrementalPageCanvasPageInfo {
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

export interface IncrementalPageCanvasRenderResult {
  sourceRevision: number
  frameKind: IncrementalSvgFrame['frameKind']
  pageCount: number
  pages: IncrementalPageCanvasPageInfo[]
  documentSize: {
    width: number
    height: number
  }
}

export interface IncrementalPageCanvasRenderer {
  applyFrame(frame: IncrementalSvgFrame): Promise<IncrementalPageCanvasRenderResult>
  dispose(options?: IncrementalPageCanvasRendererDisposeOptions): void
}

export interface IncrementalPageCanvasRendererDisposeOptions {
  releaseSession?: boolean
  clearRoot?: boolean
}

export interface IncrementalPageCanvasRendererOptions {
  rootElement: HTMLElement
  wasmModule?: InitInput | null | undefined
  renderer?: TypstRenderer
}

interface IncrementalPageCanvasDocumentLayout {
  pageCount: number
  pages: IncrementalPageCanvasPageInfo[]
  documentSize: {
    width: number
    height: number
  }
}

interface IncrementalPageCanvasPageRecord {
  key: string
  pageElement: HTMLDivElement
  canvas: HTMLCanvasElement
}

export async function createIncrementalPageCanvasRenderer({
  rootElement,
  wasmModule,
  renderer
}: IncrementalPageCanvasRendererOptions): Promise<IncrementalPageCanvasRenderer> {
  const typstRenderer = renderer ?? (await createBrowserTypstRenderer(wasmModule))
  const usesInjectedRenderer = Boolean(renderer)
  let session: RenderSession | null = typstRenderer.create_session()
  let initialized = false
  let operationTail: Promise<void> = Promise.resolve()
  let disposed = false
  const pageRecords = new Map<number, IncrementalPageCanvasPageRecord>()

  return {
    applyFrame(frame) {
      return enqueueRendererOperation(async () => {
        if (disposed) {
          throw new Error('Cannot apply an incremental page canvas frame after disposal')
        }

        if (!session) {
          session = typstRenderer.create_session()
          initialized = false
        }

        const payload = decodeIncrementalFramePayload(frame)
        if (frame.frameKind === 'new') {
          initialized = false
        } else if (!initialized) {
          throw new Error('Cannot apply diff-v1 page canvas frame before a new frame')
        }

        const currentSession = session
        typstRenderer.manipulate_data(
          currentSession,
          frame.frameKind === 'new' ? 'reset' : 'merge',
          payload
        )
        const layout = readIncrementalPageCanvasDocumentLayout(currentSession)
        await renderPageRecords({
          layout,
          pageRecords,
          rootElement,
          session: currentSession,
          typstRenderer,
          usesInjectedRenderer
        })
        initialized = true

        return {
          sourceRevision: frame.sourceRevision,
          frameKind: frame.frameKind,
          pageCount: layout.pageCount,
          pages: layout.pages,
          documentSize: layout.documentSize
        }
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
      pageRecords.clear()
      initialized = false
    }
  }

  function enqueueRendererOperation<T>(operation: () => T | Promise<T>): Promise<T> {
    const nextOperation = operationTail
      .catch(() => undefined)
      .then(async () => operation())

    operationTail = nextOperation.then(
      () => undefined,
      () => undefined
    )

    return nextOperation
  }
}

async function renderPageRecords({
  layout,
  pageRecords,
  rootElement,
  session,
  typstRenderer,
  usesInjectedRenderer
}: {
  layout: IncrementalPageCanvasDocumentLayout
  pageRecords: Map<number, IncrementalPageCanvasPageRecord>
  rootElement: HTMLElement
  session: RenderSession
  typstRenderer: TypstRenderer
  usesInjectedRenderer: boolean
}): Promise<void> {
  const rootWidth = Math.max(1, rootElement.clientWidth || layout.documentSize.width || 1)
  const devicePixelRatio = Math.max(1, window.devicePixelRatio || 1)
  const nextPageRecords = new Map<number, IncrementalPageCanvasPageRecord>()
  const orderedPageElements: HTMLDivElement[] = []

  for (const page of layout.pages) {
    const pixelPerPt = clampCanvasPixelPerPt((rootWidth * devicePixelRatio) / page.pageSize.width)
    const canvasWidth = Math.max(1, Math.ceil(page.pageSize.width * pixelPerPt))
    const canvasHeight = Math.max(1, Math.ceil(page.pageSize.height * pixelPerPt))
    const key = createIncrementalPageCanvasPageRecordKey({
      canvasHeight,
      canvasWidth,
      pageHeight: page.pageSize.height,
      pageWidth: page.pageSize.width
    })
    const existingRecord = pageRecords.get(page.pageIndex)
    const record =
      existingRecord?.key === key
        ? existingRecord
        : createIncrementalPageCanvasPageRecord({
            canvasHeight,
            canvasWidth,
            key,
            page
          })
    const context = usesInjectedRenderer
      ? ({ canvas: record.canvas } as unknown as CanvasRenderingContext2D)
      : record.canvas.getContext('2d')
    if (!context) {
      throw new Error(`Cannot create a 2D canvas context for Typst page ${page.pageIndex}`)
    }

    const options = (usesInjectedRenderer ? {} : new RenderPageImageOptions()) as RenderPageImageOptions
    options.page_off = page.pageIndex
    options.pixel_per_pt = pixelPerPt
    options.background_color = '#ffffff'
    options.data_selection = 1
    await typstRenderer.render_page_to_canvas(session, context, options)

    nextPageRecords.set(page.pageIndex, record)
    orderedPageElements.push(record.pageElement)
  }

  pageRecords.clear()
  for (const [pageIndex, record] of nextPageRecords) {
    pageRecords.set(pageIndex, record)
  }
  rootElement.replaceChildren(...orderedPageElements)
}

function createIncrementalPageCanvasPageRecord({
  canvasHeight,
  canvasWidth,
  key,
  page
}: {
  canvasHeight: number
  canvasWidth: number
  key: string
  page: IncrementalPageCanvasPageInfo
}): IncrementalPageCanvasPageRecord {
  const pageElement = document.createElement('div')
  pageElement.className = 'typstIncrementalCanvasPage'
  pageElement.dataset.pageIndex = String(page.pageIndex)
  pageElement.style.aspectRatio = `${page.pageSize.width} / ${page.pageSize.height}`

  const canvas = document.createElement('canvas')
  canvas.className = 'typstIncrementalPageCanvas'
  canvas.width = canvasWidth
  canvas.height = canvasHeight
  pageElement.append(canvas)

  return {
    key,
    pageElement,
    canvas
  }
}

function createIncrementalPageCanvasPageRecordKey({
  canvasHeight,
  canvasWidth,
  pageHeight,
  pageWidth
}: {
  canvasHeight: number
  canvasWidth: number
  pageHeight: number
  pageWidth: number
}): string {
  return [pageWidth, pageHeight, canvasWidth, canvasHeight].join(':')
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

function decodeIncrementalFramePayload(frame: IncrementalSvgFrame): Uint8Array {
  const bytes = decodeBase64Bytes(frame.frameBase64)
  if (bytes.byteLength !== frame.byteLength) {
    throw new Error(
      `Incremental page canvas frame byte length mismatch: expected ${frame.byteLength}, got ${bytes.byteLength}`
    )
  }

  const separatorIndex = bytes.indexOf(frameSeparator)
  if (separatorIndex <= 0) {
    throw new Error('Incremental page canvas frame is missing its protocol prefix')
  }

  const prefix = new TextDecoder().decode(bytes.slice(0, separatorIndex))
  if (prefix !== frame.frameKind) {
    throw new Error(
      `Incremental page canvas frame kind mismatch: metadata says ${frame.frameKind}, bytes say ${prefix}`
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

function readIncrementalPageCanvasDocumentLayout(
  session: RenderSession
): IncrementalPageCanvasDocumentLayout {
  const pagesInfo = session.pages_info
  const pages: IncrementalPageCanvasPageInfo[] = []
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
      height: yOffset + Math.max(0, pages.length - 1) * pageGapPx
    }
  }
}

function clampCanvasPixelPerPt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return minPixelPerPt
  }

  const bucketed = Math.ceil((value - 1e-3) * 4) / 4
  return Math.min(maxPixelPerPt, Math.max(minPixelPerPt, bucketed))
}

function freeRenderSession(session: RenderSession): void {
  try {
    session.free()
  } catch (error) {
    console.warn('Failed to free typst.ts render session after page canvas renderer disposal', error)
  }
}
