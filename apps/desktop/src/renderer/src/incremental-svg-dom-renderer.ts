import initTypstRendererWasm, {
  type InitInput,
  RenderSession,
  TypstRenderer
} from '@myriaddreamin/typst-ts-renderer'
import { patchRoot } from '@myriaddreamin/typst.ts/render/svg/patch'

import type { IncrementalSvgFrame } from '../../shared/document-intelligence'

const frameSeparator = ','.charCodeAt(0)
const fullWindow = {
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

export interface IncrementalSvgDomRenderer {
  applyFrame(frame: IncrementalSvgFrame): Promise<IncrementalSvgDomRenderResult>
  dispose(): void
}

export interface IncrementalSvgDomRendererOptions {
  rootElement: HTMLElement
  wasmModule?: InitInput | null | undefined
  renderer?: TypstRenderer
}

export async function createIncrementalSvgDomRenderer({
  rootElement,
  wasmModule,
  renderer
}: IncrementalSvgDomRendererOptions): Promise<IncrementalSvgDomRenderer> {
  const typstRenderer = renderer ?? (await getSharedTypstRenderer(wasmModule))
  let session: RenderSession | null = typstRenderer.create_session()
  let initialized = false

  return {
    async applyFrame(frame) {
      if (!session) {
        session = typstRenderer.create_session()
        initialized = false
      }

      const payload = decodeIncrementalSvgFramePayload(frame)
      if (frame.frameKind === 'new') {
        typstRenderer.reset(session)
        rootElement.replaceChildren()
        initialized = false
      } else if (!initialized) {
        throw new Error('Cannot apply diff-v1 SVG frame before a new frame')
      }

      typstRenderer.manipulate_data(session, 'merge', payload)
      const patchSvg = typstRenderer.render_svg_diff(
        session,
        fullWindow.loX,
        fullWindow.loY,
        fullWindow.hiX,
        fullWindow.hiY
      )
      applySvgPatch(rootElement, patchSvg)
      initialized = true

      const pages = readIncrementalSvgPages(session)
      return {
        sourceRevision: frame.sourceRevision,
        frameKind: frame.frameKind,
        pageCount: pages.length,
        pages,
        documentSize: {
          width: session.doc_width,
          height: session.doc_height
        }
      }
    },

    dispose() {
      if (session) {
        session.free()
        session = null
      }
      rootElement.replaceChildren()
      initialized = false
    }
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
