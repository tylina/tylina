import type {
  PresentationEditableElement,
  PresentationExportModel,
  PresentationPageModel
} from '../presentation-export'

const MAX_PRESENTATION_PAGES = 1_000
const MAX_PRESENTATION_ELEMENTS = 100_000
const MAX_PAGE_BACKGROUND_BYTES = 16 * 1024 * 1024
const MAX_TOTAL_BACKGROUND_BYTES = 64 * 1024 * 1024
const FRAME_BOUNDS_TOLERANCE = 0.01

export function expectPresentationExportModel(response: unknown): PresentationExportModel {
  if (!isRecord(response) || !isRecord(response.presentationExportModel)) {
    throw new Error('Tinymist sidecar response did not include a presentation export model')
  }
  const model = response.presentationExportModel
  if (!Array.isArray(model.pages) || model.pages.length === 0) {
    throw new Error('Tinymist sidecar returned an invalid presentation export model')
  }
  if (model.pages.length > MAX_PRESENTATION_PAGES) {
    throw new Error(`Tinymist presentation model exceeds the ${MAX_PRESENTATION_PAGES}-page budget`)
  }
  if (
    !model.pages.every(isPresentationPage) ||
    !Array.isArray(model.fonts) ||
    !model.fonts.every((font) => typeof font === 'string') ||
    !Array.isArray(model.warnings) ||
    !model.warnings.every((warning) => typeof warning === 'string') ||
    !isNonNegativeInteger(model.editableTextCount) ||
    !isNonNegativeInteger(model.editableShapeCount) ||
    !isNonNegativeInteger(model.fallbackTextCount) ||
    !isNonNegativeInteger(model.fallbackShapeCount)
  ) {
    throw new Error('Tinymist sidecar returned an invalid presentation export model')
  }
  const pageIndexes = new Set(model.pages.map((page) => page.pageIndex))
  const elementCount = model.pages.reduce((count, page) => count + page.elements.length, 0)
  if (elementCount > MAX_PRESENTATION_ELEMENTS) {
    throw new Error(
      `Tinymist presentation model exceeds the ${MAX_PRESENTATION_ELEMENTS}-element budget`
    )
  }
  let totalBackgroundBytes = 0
  for (const page of model.pages) {
    const pageBackgroundBytes = boundedUtf8ByteLength(
      page.nonTextSvg,
      MAX_PAGE_BACKGROUND_BYTES
    ) + page.nonTextPngBase64.length
    if (pageBackgroundBytes > MAX_PAGE_BACKGROUND_BYTES) {
      throw new Error('Tinymist presentation model exceeds the per-page background budget')
    }
    totalBackgroundBytes += pageBackgroundBytes
    if (totalBackgroundBytes > MAX_TOTAL_BACKGROUND_BYTES) {
      throw new Error('Tinymist presentation model exceeds the total background budget')
    }
  }
  const editableTextCount = model.pages.reduce((count, page) =>
    count + page.elements.filter((element) => element.kind === 'text').length, 0)
  const editableShapeCount = model.pages.reduce((count, page) =>
    count + page.elements.filter((element) => element.kind === 'rectangle').length, 0)
  const fallbackTextCount = model.pages.reduce((count, page) =>
    count + page.fallbackTextCount, 0)
  const fallbackShapeCount = model.pages.reduce((count, page) =>
    count + page.fallbackShapeCount, 0)
  if (
    pageIndexes.size !== model.pages.length ||
    !model.pages.every((page, index) => page.pageIndex === index) ||
    !model.pages.every((page) => page.elements.every((element) =>
      element.x >= 0 &&
      element.y >= 0 &&
      element.x + element.width <= page.width + FRAME_BOUNDS_TOLERANCE &&
      element.y + element.height <= page.height + FRAME_BOUNDS_TOLERANCE &&
      (element.kind !== 'slideLink' || pageIndexes.has(element.pageIndex))
    )) ||
    editableTextCount !== model.editableTextCount ||
    editableShapeCount !== model.editableShapeCount ||
    fallbackTextCount !== model.fallbackTextCount ||
    fallbackShapeCount !== model.fallbackShapeCount
  ) {
    throw new Error('Tinymist sidecar returned inconsistent presentation export counts')
  }
  return model as unknown as PresentationExportModel
}

function isPresentationPage(value: unknown): value is PresentationPageModel {
  return isRecord(value) &&
    isNonNegativeInteger(value.pageIndex) &&
    isPositiveFinite(value.width) &&
    isPositiveFinite(value.height) &&
    typeof value.nonTextSvg === 'string' &&
    value.nonTextSvg.trimStart().startsWith('<svg') &&
    typeof value.nonTextPngBase64 === 'string' &&
    value.nonTextPngBase64.startsWith('iVBOR') &&
    Array.isArray(value.elements) &&
    value.elements.every(isPresentationElement) &&
    isNonNegativeInteger(value.fallbackTextCount) &&
    isNonNegativeInteger(value.fallbackShapeCount)
}

function isPresentationElement(value: unknown): value is PresentationEditableElement {
  if (
    !isRecord(value) ||
    !isFiniteNumber(value.x) ||
    !isFiniteNumber(value.y) ||
    !isPositiveFinite(value.width) ||
    !isPositiveFinite(value.height)
  ) return false
  if (value.kind === 'link') return typeof value.url === 'string'
  if (value.kind === 'slideLink') return isNonNegativeInteger(value.pageIndex)
  if (value.kind === 'rectangle') {
    return typeof value.fillColor === 'string' && /^#[0-9a-f]{6}$/iu.test(value.fillColor)
  }
  return value.kind === 'text' &&
    typeof value.text === 'string' &&
    typeof value.fontFamily === 'string' &&
    isPositiveFinite(value.fontSize) &&
    typeof value.color === 'string' &&
    /^#[0-9a-f]{6}$/iu.test(value.color) &&
    typeof value.bold === 'boolean' &&
    typeof value.italic === 'boolean'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function boundedUtf8ByteLength(value: string, limit: number): number {
  let bytes = 0
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index) ?? 0
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4
    if (code > 0xffff) index += 1
    if (bytes > limit) return bytes
  }
  return bytes
}
