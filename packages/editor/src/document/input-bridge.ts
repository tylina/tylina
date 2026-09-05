import { createPageOverlayCaretBox } from '../editor/state'
import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'

export interface DocumentInputBridgeTextEvent {
  nativeEvent: Event & {
    data?: unknown
  }
  currentTarget: EventTarget
}

export interface DocumentInputBridgeRenderedPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pageOffset?: {
    x: number
    y: number
  } | null
}

export interface DocumentInputBridgePlacement {
  pageIndex: number
  style: {
    height: string
    left: string
    top: string
  }
}

export type DocumentInputBridgeNonComposingInputAction =
  | {
      action: 'insert-text'
      text: string
    }
  | {
      action: 'commit-composition'
      text: string
    }
  | {
      action: 'cancel-composition'
    }
  | {
      action: 'dedupe-composition-commit'
    }
  | {
      action: 'ignore-active-composition-input'
    }
  | {
      action: 'ignore'
    }

export function shouldUpdateDocumentCompositionPreview({
  compositionActive,
  nativeIsComposing
}: {
  compositionActive: boolean
  nativeIsComposing: boolean
}): boolean {
  return compositionActive || nativeIsComposing
}

export function resolveDocumentInputBridgeNonComposingInput({
  inputType,
  eventData,
  currentValue,
  compositionActive = false,
  compositionJustEnded,
  compositionCommitText
}: {
  inputType: string
  eventData: string
  currentValue: string
  compositionActive?: boolean
  compositionJustEnded: boolean
  compositionCommitText: string | null
  hasSourceSelection: boolean
}): DocumentInputBridgeNonComposingInputAction {
  const isExplicitCompositionInput = inputType.toLowerCase().includes('composition')

  if (compositionActive && !compositionJustEnded && !isExplicitCompositionInput) {
    return { action: 'ignore-active-composition-input' }
  }

  if (isDocumentInputBridgeLineBreakInput(inputType)) {
    return { action: 'ignore' }
  }

  const text = createDocumentInputBridgeTextFromValues({
    eventData,
    currentValue: stripStaleCompositionCommitPrefix({
      currentValue,
      compositionJustEnded,
      compositionCommitText,
      isExplicitCompositionInput
    }),
    preferEventData:
      isExplicitCompositionInput ||
      (compositionJustEnded && eventData !== compositionCommitText)
  })
  const isCommitEcho =
    compositionJustEnded &&
    compositionCommitText !== null &&
    text === compositionCommitText

  if (!text) {
    return isExplicitCompositionInput ? { action: 'cancel-composition' } : { action: 'ignore' }
  }

  if (isCommitEcho || (isExplicitCompositionInput && compositionCommitText !== null)) {
    return { action: 'dedupe-composition-commit' }
  }

  if (isExplicitCompositionInput) {
    return {
      action: 'commit-composition',
      text
    }
  }

  return {
    action: 'insert-text',
    text
  }
}

export function isDocumentInputBridgeLineBreakInput(inputType: string): boolean {
  const normalized = inputType.toLowerCase()
  return normalized === 'insertlinebreak' || normalized === 'insertparagraph'
}

export function extractDocumentInputBridgeText(
  event: DocumentInputBridgeTextEvent,
  { preferEventData = false }: { preferEventData?: boolean } = {}
): string {
  const eventData =
    typeof event.nativeEvent.data === 'string' ? event.nativeEvent.data : ''
  const currentValue =
    event.currentTarget instanceof HTMLTextAreaElement
      ? event.currentTarget.value
      : ''

  if (preferEventData && eventData) {
    return eventData
  }

  return currentValue || eventData
}

export function extractDocumentCompositionEndText(
  event: Pick<DocumentInputBridgeTextEvent, 'nativeEvent'>
): string {
  return typeof event.nativeEvent.data === 'string' ? event.nativeEvent.data : ''
}

export function createDocumentInputBridgeStyle({
  selectedRenderedPositions,
  pageIndex,
  pageSize
}: {
  selectedRenderedPositions: RenderedPosition[]
  pageIndex: number
  pageSize: { width: number; height: number }
}): DocumentInputBridgePlacement['style'] | undefined {
  const selectedRenderedPosition = selectedRenderedPositions[0]
  if (!selectedRenderedPosition || selectedRenderedPosition.pageIndex !== pageIndex) {
    return undefined
  }

  const overlayBox = createPageOverlayCaretBox({
    position: selectedRenderedPosition,
    pageSize
  })

  return {
    height: `${overlayBox.heightPercent}%`,
    left: `${overlayBox.leftPercent}%`,
    top: `${overlayBox.topPercent}%`
  }
}

export function createDocumentInputBridgePlacement({
  selectedRenderedPositions,
  svgPages
}: {
  selectedRenderedPositions: RenderedPosition[]
  svgPages: DocumentInputBridgeRenderedPage[]
}): DocumentInputBridgePlacement | null {
  const selectedRenderedPosition = selectedRenderedPositions[0]
  if (!selectedRenderedPosition) {
    return null
  }

  const page = svgPages.find(
    (candidate) => candidate.pageIndex === selectedRenderedPosition.pageIndex
  )
  if (!page) {
    return null
  }

  const style = createDocumentInputBridgeStyle({
    selectedRenderedPositions,
    pageIndex: selectedRenderedPosition.pageIndex,
    pageSize: page.pageSize
  })

  return style ? { pageIndex: selectedRenderedPosition.pageIndex, style } : null
}

export function createDocumentInputBridgeStackStyle({
  placement,
  svgPages,
  documentSize,
  slidesMode
}: {
  placement: DocumentInputBridgePlacement
  svgPages: readonly DocumentInputBridgeRenderedPage[]
  documentSize: { width: number; height: number }
  slidesMode: boolean
}): DocumentInputBridgePlacement['style'] | undefined {
  if (slidesMode) return { ...placement.style }

  const page = svgPages.find(
    (candidate) => candidate.pageIndex === placement.pageIndex
  )
  if (!page || documentSize.width <= 0 || documentSize.height <= 0) {
    return undefined
  }

  const pageOffset = page.pageOffset ?? { x: 0, y: 0 }
  const pageLeft = percentageValue(placement.style.left) * page.pageSize.width
  const pageTop = percentageValue(placement.style.top) * page.pageSize.height
  const caretHeight = percentageValue(placement.style.height) * page.pageSize.height

  return {
    left: `${((pageOffset.x + pageLeft) / documentSize.width) * 100}%`,
    top: `${((pageOffset.y + pageTop) / documentSize.height) * 100}%`,
    height: `${(caretHeight / documentSize.height) * 100}%`
  }
}

function percentageValue(value: string): number {
  const numeric = Number.parseFloat(value)
  return Number.isFinite(numeric) ? numeric / 100 : 0
}

function stripStaleCompositionCommitPrefix({
  currentValue,
  compositionJustEnded,
  compositionCommitText,
  isExplicitCompositionInput
}: {
  currentValue: string
  compositionJustEnded: boolean
  compositionCommitText: string | null
  isExplicitCompositionInput: boolean
}): string {
  if (
    !compositionJustEnded ||
    isExplicitCompositionInput ||
    !compositionCommitText ||
    !currentValue.startsWith(compositionCommitText) ||
    currentValue === compositionCommitText
  ) {
    return currentValue
  }

  return currentValue.slice(compositionCommitText.length)
}

function createDocumentInputBridgeTextFromValues({
  eventData,
  currentValue,
  preferEventData
}: {
  eventData: string
  currentValue: string
  preferEventData: boolean
}): string {
  return preferEventData && eventData ? eventData : currentValue || eventData
}
