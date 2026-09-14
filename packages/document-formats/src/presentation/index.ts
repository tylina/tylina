import PptxGenJS from 'pptxgenjs'
import type {
  PresentationExportModel,
  PresentationLinkElement,
  PresentationRectangleElement,
  PresentationSlideLinkElement,
  PresentationTextElement
} from '@tylina/document-intelligence'
import { embedSvgSlideBackgrounds, type SvgSlideBackground } from './svg-background'
import {
  countEditablePresentationLinks,
  omittedSlideLinkWarning,
  supportedPresentationExternalUrl
} from './model'
import type { VisualPresentationPage } from './png-page'

export type { VisualPresentationPage } from './png-page'

export type {
  PresentationEditableElement,
  PresentationExportModel,
  PresentationLinkElement,
  PresentationPageModel,
  PresentationRectangleElement,
  PresentationSlideLinkElement,
  PresentationTextElement
} from '@tylina/document-intelligence'

const POINTS_PER_INCH = 72
const MAX_PAGES = 1_000
const MAX_ELEMENTS = 100_000
const MAX_VECTOR_BYTES_PER_PAGE = 16 * 1024 * 1024
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const MAX_INTERMEDIATE_BYTES = 128 * 1024 * 1024

export interface PresentationArtifact {
  bytes: Uint8Array<ArrayBuffer>
  pageCount: number
  editableTextCount: number
  editableShapeCount: number
  editableLinkCount: number
  fallbackTextCount: number
  fallbackShapeCount: number
  warnings: string[]
}

export interface VisualPresentationRequest {
  title: string
  pages: VisualPresentationPage[]
  notesByPageIndex?: ReadonlyMap<number, string>
}

export interface EditablePresentationRequest {
  title: string
  model: PresentationExportModel
  notesByPageIndex?: ReadonlyMap<number, string>
}

export async function createVisualPptx(
  _request: VisualPresentationRequest
): Promise<PresentationArtifact> {
  const request = _request
  const pages = normalizedPages(request.pages)
  const pptx = createPresentation(request.title, pages[0].width, pages[0].height)
  for (const page of pages) {
    const slide = pptx.addSlide()
    slide.addImage({
      data: `data:image/png;base64,${page.pngBase64}`,
      x: 0,
      y: 0,
      w: toInches(page.width),
      h: toInches(page.height),
      altText: `Rendered document page ${page.pageIndex + 1}`
    })
    addNotes(slide, request.notesByPageIndex?.get(page.pageIndex))
  }
  const bytes = await writePresentation(pptx)
  return {
    bytes,
    pageCount: pages.length,
    editableTextCount: 0,
    editableShapeCount: 0,
    editableLinkCount: 0,
    fallbackTextCount: 0,
    fallbackShapeCount: 0,
    warnings: []
  }
}

export async function createEditablePptx(
  _request: EditablePresentationRequest
): Promise<PresentationArtifact> {
  const request = _request
  const pages = normalizedPages(request.model.pages)
  const elementCount = pages.reduce((sum, page) => sum + page.elements.length, 0)
  if (elementCount > MAX_ELEMENTS) {
    throw new Error(`Editable PPTX exceeds the ${MAX_ELEMENTS}-element budget`)
  }
  const pptx = createPresentation(request.title, pages[0].width, pages[0].height)
  const slideNumbers = new Map(pages.map((page, index) => [page.pageIndex, index + 1]))
  const editableLinkCount = countEditablePresentationLinks(pages)
  const omittedSlideLinkCount = pages.reduce((count, page) => count + page.elements
    .filter((element) => element.kind === 'slideLink' && !slideNumbers.has(element.pageIndex))
    .length, 0)
  const backgrounds: SvgSlideBackground[] = []
  for (const page of pages) {
    if (new TextEncoder().encode(page.nonTextSvg).byteLength > MAX_VECTOR_BYTES_PER_PAGE) {
      throw new Error('An editable PPTX vector background exceeds the 16 MB page budget')
    }
    const slide = pptx.addSlide()
    assertPng(page.nonTextPngBase64)
    const objectName = `Tylina vector background ${page.pageIndex + 1}`
    slide.addImage({
      data: `data:image/png;base64,${page.nonTextPngBase64}`,
      x: 0,
      y: 0,
      w: toInches(page.width),
      h: toInches(page.height),
      altText: `Non-editable document artwork for page ${page.pageIndex + 1}`,
      objectName
    })
    backgrounds.push({ slideNumber: backgrounds.length + 1, objectName, svg: page.nonTextSvg })
    for (const element of page.elements) {
      if (element.kind === 'text') addEditableText(slide, element)
      if (element.kind === 'rectangle') addEditableRectangle(pptx, slide, element)
    }
    for (const element of page.elements) {
      if (element.kind === 'link') addLinkOverlay(pptx, slide, element)
      if (element.kind === 'slideLink') {
        addSlideLinkOverlay(pptx, slide, element, slideNumbers)
      }
    }
    addNotes(slide, request.notesByPageIndex?.get(page.pageIndex))
  }
  const bytes = embedSvgSlideBackgrounds(
    await writePresentation(pptx, false, MAX_INTERMEDIATE_BYTES),
    backgrounds
  )
  assertOutputSize(bytes)
  return {
    bytes,
    pageCount: pages.length,
    editableTextCount: request.model.editableTextCount,
    editableShapeCount: request.model.editableShapeCount,
    editableLinkCount,
    fallbackTextCount: request.model.fallbackTextCount,
    fallbackShapeCount: request.model.fallbackShapeCount,
    warnings: [...new Set([
      ...request.model.warnings,
      ...(omittedSlideLinkCount > 0
        ? [omittedSlideLinkWarning(omittedSlideLinkCount)]
        : [])
    ])]
  }
}

function createPresentation(
  title: string,
  width: number,
  height: number
): PptxGenJS {
  const pptx = new PptxGenJS()
  pptx.defineLayout({
    name: 'TYLINA_DOCUMENT',
    width: toInches(width),
    height: toInches(height)
  })
  pptx.layout = 'TYLINA_DOCUMENT'
  pptx.author = 'Tylina'
  pptx.company = 'Tylina'
  pptx.subject = 'Exported from a Typst document'
  pptx.title = title
  return pptx
}

function normalizedPages<T extends { pageIndex: number; width: number; height: number }>(
  source: readonly T[]
): T[] {
  if (source.length === 0) throw new Error('PPTX export requires at least one page')
  if (source.length > MAX_PAGES) throw new Error(`PPTX export exceeds the ${MAX_PAGES}-page budget`)
  const pages = [...source].sort((left, right) => left.pageIndex - right.pageIndex)
  const first = pages[0]
  const indexes = new Set<number>()
  for (const page of pages) {
    if (
      !Number.isInteger(page.pageIndex) ||
      page.pageIndex < 0 ||
      !Number.isFinite(page.width) ||
      !Number.isFinite(page.height) ||
      page.width <= 0 ||
      page.height <= 0
    ) {
      throw new Error('PPTX export received invalid page geometry')
    }
    if (indexes.has(page.pageIndex)) throw new Error('PPTX export received duplicate page indexes')
    indexes.add(page.pageIndex)
    if (!approximatelyEqual(page.width, first.width) || !approximatelyEqual(page.height, first.height)) {
      throw new Error('PPTX export requires every slide to have the same page size')
    }
  }
  return pages
}

function addEditableText(
  slide: PptxGenJS.Slide,
  element: PresentationTextElement
): void {
  validateElementBounds(element)
  if (!element.text) return
  slide.addText(element.text, {
    x: toInches(element.x),
    y: toInches(element.y),
    w: toInches(element.width),
    h: toInches(element.height),
    margin: 0,
    fontFace: element.fontFamily || 'Arial',
    fontSize: positiveNumber(element.fontSize, 'font size'),
    color: cleanHexColor(element.color),
    bold: element.bold,
    italic: element.italic,
    breakLine: false,
    fit: 'shrink',
    valign: 'top',
    isTextBox: true,
    objectName: 'Editable Typst text'
  })
}

function addEditableRectangle(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  element: PresentationRectangleElement
): void {
  validateElementBounds(element)
  const color = cleanHexColor(element.fillColor)
  slide.addShape(pptx.ShapeType.rect, {
    x: toInches(element.x),
    y: toInches(element.y),
    w: toInches(element.width),
    h: toInches(element.height),
    fill: { color },
    line: { color, transparency: 100, width: 0.01 },
    objectName: 'Editable Typst rectangle'
  })
}

function addLinkOverlay(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  element: PresentationLinkElement
): void {
  validateElementBounds(element)
  const url = supportedPresentationExternalUrl(element.url)
  if (!url) return
  slide.addShape(pptx.ShapeType.rect, {
    x: toInches(element.x),
    y: toInches(element.y),
    w: toInches(element.width),
    h: toInches(element.height),
    fill: { color: 'FFFFFF', transparency: 100 },
    line: { color: 'FFFFFF', transparency: 100 },
    hyperlink: { url },
    objectName: 'Typst hyperlink'
  })
}

function addSlideLinkOverlay(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  element: PresentationSlideLinkElement,
  slideNumbers: ReadonlyMap<number, number>
): void {
  validateElementBounds(element)
  const target = slideNumbers.get(element.pageIndex)
  if (target === undefined) return
  slide.addShape(pptx.ShapeType.rect, {
    x: toInches(element.x),
    y: toInches(element.y),
    w: toInches(element.width),
    h: toInches(element.height),
    fill: { color: 'FFFFFF', transparency: 100 },
    line: { color: 'FFFFFF', transparency: 100 },
    hyperlink: { slide: target },
    objectName: 'Typst slide hyperlink'
  })
}

function validateElementBounds(element: {
  x: number
  y: number
  width: number
  height: number
}): void {
  for (const [label, value] of Object.entries({
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height
  })) {
    if (!Number.isFinite(value)) throw new Error(`PPTX element has an invalid ${label}`)
  }
  if (element.width <= 0 || element.height <= 0) {
    throw new Error('PPTX element width and height must be positive')
  }
}

function addNotes(slide: PptxGenJS.Slide, notes: string | undefined): void {
  const normalized = notes?.trim()
  if (normalized) slide.addNotes(normalized)
}

async function writePresentation(
  pptx: PptxGenJS,
  compression = true,
  maxBytes = MAX_OUTPUT_BYTES
): Promise<Uint8Array<ArrayBuffer>> {
  const output = await pptx.write({ outputType: 'uint8array', compression })
  const bytes = output instanceof Uint8Array
    ? exactArrayBufferView(output)
    : output instanceof ArrayBuffer
      ? new Uint8Array(output)
      : output instanceof Blob
        ? new Uint8Array(await output.arrayBuffer())
        : null
  if (!bytes) throw new Error('PPTX writer returned an unsupported output type')
  if (bytes.byteLength > maxBytes) throw new Error('PPTX working data exceeds its memory budget')
  return bytes
}

function exactArrayBufferView(value: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    value.buffer instanceof ArrayBuffer &&
    value.byteOffset === 0 &&
    value.byteLength === value.buffer.byteLength
  ) return value as Uint8Array<ArrayBuffer>
  return value.slice()
}

function assertPng(value: string): void {
  if (!value.startsWith('iVBOR')) throw new Error('PPTX background fallback is not a PNG image')
}

function assertOutputSize(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_OUTPUT_BYTES) throw new Error('PPTX output exceeds the 64 MB budget')
}

function cleanHexColor(value: string): string {
  const color = value.startsWith('#') ? value.slice(1) : value
  return /^[0-9a-f]{6}$/iu.test(color) ? color.toLocaleUpperCase() : '000000'
}

function positiveNumber(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`PPTX text has an invalid ${label}`)
  return value
}

function toInches(points: number): number {
  return points / POINTS_PER_INCH
}

function approximatelyEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= Math.max(0.01, Math.abs(right) * 0.00001)
}
