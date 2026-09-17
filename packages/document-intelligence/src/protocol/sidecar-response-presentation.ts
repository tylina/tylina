import type {
  PresentationEditableElement,
  PresentationExportModel,
  PresentationFallbackLayer,
  PresentationPageBackground,
  PresentationPageModel,
  PresentationTextBox,
  PresentationVectorGroup
} from '../presentation-export'

const MAX_PRESENTATION_PAGES = 1_000
const MAX_PRESENTATION_ELEMENTS = 100_000
const MAX_PRESENTATION_FALLBACK_LAYERS = 512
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
    const compilerBackgroundBytes = page.background?.kind === 'svg'
      ? boundedUtf8ByteLength(page.background.svg, MAX_PAGE_BACKGROUND_BYTES)
      : 0
    const pageBackgroundBytes = compilerBackgroundBytes + page.fallbackLayers.reduce((bytes, layer) =>
      bytes + boundedUtf8ByteLength(layer.svg, MAX_PAGE_BACKGROUND_BYTES), 0
    ) + page.elements.reduce((bytes, element) =>
      bytes + (element.kind === 'image' ? element.dataBase64.length : 0), 0)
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
    count + page.elements.filter((element) =>
      element.kind === 'rectangle' || element.kind === 'image'
    ).length, 0)
  const fallbackTextCount = model.pages.reduce((count, page) =>
    count + page.fallbackTextCount, 0)
  const fallbackShapeCount = model.pages.reduce((count, page) =>
    count + page.fallbackShapeCount, 0)
  if (
    pageIndexes.size !== model.pages.length ||
    !model.pages.every((page, index) => page.pageIndex === index)
  ) {
    throw new Error('Tinymist sidecar returned inconsistent presentation page indexes')
  }
  if (!model.pages.every((page) => page.elements.every((element) =>
    element.x >= 0 &&
    element.y >= 0 &&
    element.x + element.width <= page.width + FRAME_BOUNDS_TOLERANCE &&
    element.y + element.height <= page.height + FRAME_BOUNDS_TOLERANCE &&
    (element.kind !== 'slideLink' || pageIndexes.has(element.pageIndex))
  ))) {
    throw new Error('Tinymist sidecar returned invalid presentation element bounds or links')
  }
  if (!model.pages.every(hasValidPaintOrder)) {
    throw new Error('Tinymist sidecar returned inconsistent presentation paint order')
  }
  if (!model.pages.every(hasValidCompilerTextBoxes)) {
    throw new Error('Tinymist sidecar returned non-contiguous presentation text boxes')
  }
  if (!model.pages.every(hasValidVectorGroups)) {
    throw new Error('Tinymist sidecar returned invalid presentation vector groups')
  }
  if (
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
    (value.background === undefined || value.background === null ||
      isPresentationPageBackground(value.background)) &&
    Array.isArray(value.fallbackLayers) &&
    value.fallbackLayers.length <= MAX_PRESENTATION_FALLBACK_LAYERS &&
    value.fallbackLayers.every(isPresentationFallbackLayer) &&
    Array.isArray(value.elements) &&
    value.elements.every(isPresentationElement) &&
    (value.vectorGroups === undefined || (
      Array.isArray(value.vectorGroups) && value.vectorGroups.every(isPresentationVectorGroup)
    )) &&
    isNonNegativeInteger(value.fallbackTextCount) &&
    isNonNegativeInteger(value.fallbackShapeCount)
}

function isPresentationPageBackground(value: unknown): value is PresentationPageBackground {
  if (!isRecord(value)) return false
  if (value.kind === 'solid') {
    return typeof value.color === 'string' && /^#[0-9a-f]{6}$/iu.test(value.color)
  }
  return value.kind === 'svg' &&
    typeof value.svg === 'string' &&
    value.svg.trimStart().startsWith('<svg')
}

function hasValidPaintOrder(page: PresentationPageModel): boolean {
  const orders = [
    ...page.fallbackLayers.map((layer) => layer.paintOrder),
    ...page.elements.flatMap((element) =>
      element.kind === 'link' || element.kind === 'slideLink' ? [] : [element.paintOrder])
  ].sort((left, right) => left - right)
  return orders.every((order, index) => order === index)
}

function isPresentationFallbackLayer(value: unknown): value is PresentationFallbackLayer {
  return isRecord(value) &&
    value.kind === 'fallback' &&
    isNonNegativeInteger(value.paintOrder) &&
    typeof value.svg === 'string' &&
    value.svg.trimStart().startsWith('<svg')
}

function hasValidCompilerTextBoxes(page: PresentationPageModel): boolean {
  const layers = [
    ...page.fallbackLayers,
    ...page.elements.filter((element) =>
      element.kind === 'text' || element.kind === 'rectangle' || element.kind === 'image')
  ].sort((left, right) => left.paintOrder - right.paintOrder)
  const definitions = new Map<string, PresentationTextBox>()
  const closed = new Set<string>()
  let active: string | undefined
  for (const layer of layers) {
    if (layer.kind !== 'text' || !layer.textBox) {
      if (active) closed.add(active)
      active = undefined
      continue
    }
    const textBox = layer.textBox
    if (textBox.x + textBox.width > page.width + FRAME_BOUNDS_TOLERANCE) return false
    const opticalTolerance = Math.max(FRAME_BOUNDS_TOLERANCE, layer.fontSize * 0.5)
    if (
      layer.x < textBox.x - opticalTolerance ||
      layer.x + layer.width > textBox.x + textBox.width + opticalTolerance
    ) return false
    const existing = definitions.get(textBox.id)
    if (existing && !sameTextBox(existing, textBox)) return false
    definitions.set(textBox.id, textBox)
    if (active !== textBox.id) {
      if (closed.has(textBox.id)) return false
      if (active) closed.add(active)
      active = textBox.id
    }
  }
  return true
}

function sameTextBox(left: PresentationTextBox, right: PresentationTextBox): boolean {
  return left.id === right.id &&
    left.paragraphId === right.paragraphId &&
    left.lineIndex === right.lineIndex &&
    left.x === right.x &&
    left.width === right.width &&
    left.alignment === right.alignment &&
    left.reflow === right.reflow &&
    left.lineSpacing === right.lineSpacing
}

function hasValidVectorGroups(page: PresentationPageModel): boolean {
  const groups = page.vectorGroups ?? []
  const ids = new Set(groups.map((group) => group.id))
  return ids.size === groups.length && groups.every((group) =>
    group.x >= 0 &&
    group.y >= 0 &&
    group.x + group.width <= page.width + FRAME_BOUNDS_TOLERANCE &&
    group.y + group.height <= page.height + FRAME_BOUNDS_TOLERANCE
  )
}

function isPresentationVectorGroup(value: unknown): value is PresentationVectorGroup {
  return isRecord(value) &&
    value.kind === 'math' &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    value.id.length <= 256 &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isPositiveFinite(value.width) &&
    isPositiveFinite(value.height)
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
    return isNonNegativeInteger(value.paintOrder) &&
      typeof value.fillColor === 'string' && /^#[0-9a-f]{6}$/iu.test(value.fillColor)
  }
  if (value.kind === 'image') {
    return isNonNegativeInteger(value.paintOrder) &&
      isPresentationImageData(value.mediaType, value.dataBase64) &&
      typeof value.altText === 'string'
  }
  return value.kind === 'text' &&
    isNonNegativeInteger(value.paintOrder) &&
    typeof value.text === 'string' &&
    typeof value.fontFamily === 'string' &&
    isPositiveFinite(value.fontSize) &&
    isFiniteNumber(value.baseline) &&
    typeof value.color === 'string' &&
    /^#[0-9a-f]{6}$/iu.test(value.color) &&
    typeof value.bold === 'boolean' &&
    typeof value.italic === 'boolean' &&
    typeof value.rtl === 'boolean' &&
    (value.textBox === null || isPresentationTextBox(value.textBox))
}

function isPresentationTextBox(value: unknown): value is PresentationTextBox {
  return isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    value.id.length <= 256 &&
    typeof value.paragraphId === 'string' &&
    value.paragraphId.length > 0 &&
    value.paragraphId.length <= 256 &&
    isNonNegativeInteger(value.lineIndex) &&
    isFiniteNumber(value.x) &&
    value.x >= 0 &&
    isPositiveFinite(value.width) &&
    (value.alignment === 'left' ||
      value.alignment === 'center' ||
      value.alignment === 'right' ||
      value.alignment === 'justify') &&
    typeof value.reflow === 'boolean' &&
    (value.lineSpacing === undefined || (value.reflow && isPositiveFinite(value.lineSpacing)))
}

function isPresentationImageData(mediaType: unknown, data: unknown): boolean {
  if (typeof data !== 'string') return false
  return (mediaType === 'image/png' && data.startsWith('iVBOR')) ||
    (mediaType === 'image/jpeg' && data.startsWith('/9j/')) ||
    (mediaType === 'image/gif' && data.startsWith('R0lGOD'))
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
