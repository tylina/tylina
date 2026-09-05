import type {
  SlideConstructorInsertion,
  SlideDeckInspection,
  SourceRange,
  WorkspaceState
} from '../index'
import { utf8OffsetToUtf16Offset } from './source-offset'
import { convertSourceRangeFromUtf8Offsets } from './source-range-response'

const SLIDE_DECK_KINDS = ['touying', 'polylux', 'generic'] as const
const SLIDE_INSERTION_KINDS = [
  'section',
  'subsection',
  'dividedSlide',
  'slide'
] as const
const SLIDE_OUTLINE_KINDS = ['section', 'slide'] as const

export function expectSlideDeckInspection(
  workspace: WorkspaceState,
  response: unknown
): SlideDeckInspection {
  if (!isRecord(response) || !isRecord(response.slideDeckInspection)) {
    throw new Error('Tinymist sidecar response did not include a slide deck inspection')
  }
  const inspection = response.slideDeckInspection
  if (
    !SLIDE_DECK_KINDS.includes(inspection.kind as (typeof SLIDE_DECK_KINDS)[number]) ||
    typeof inspection.supportsSpeakerNotes !== 'boolean' ||
    !Array.isArray(inspection.insertions) ||
    !inspection.insertions.every((kind) =>
      SLIDE_INSERTION_KINDS.includes(kind as (typeof SLIDE_INSERTION_KINDS)[number])) ||
    !Array.isArray(inspection.pages) ||
    !inspection.pages.every(isSlidePageInspection) ||
    !Array.isArray(inspection.logicalSlides) ||
    !inspection.logicalSlides.every(isSlideLogicalInspection)
  ) {
    throw new Error('Tinymist sidecar returned an invalid slide deck inspection')
  }
  return {
    kind: inspection.kind as SlideDeckInspection['kind'],
    supportsSpeakerNotes: inspection.supportsSpeakerNotes,
    insertions: inspection.insertions as SlideDeckInspection['insertions'],
    pages: inspection.pages.map((page) => {
      const item = page as Record<string, unknown>
      return {
        pageIndex: item.pageIndex as number,
        logicalSlideIndex: item.logicalSlideIndex as number,
        overlayIndex: item.overlayIndex as number,
        ...(typeof item.title === 'string' ? { title: item.title } : {}),
        ...(typeof item.speakerNote === 'string' ? { speakerNote: item.speakerNote } : {}),
        ...(typeof item.speakerNoteSource === 'string'
          ? { speakerNoteSource: item.speakerNoteSource }
          : {}),
        ...(item.speakerNoteRange
          ? {
              speakerNoteRange: convertSourceRangeFromUtf8Offsets(
                workspace,
                item.speakerNoteRange as SourceRange
              )
            }
          : {})
      }
    }),
    logicalSlides: inspection.logicalSlides.map((slide) => {
      const item = slide as Record<string, unknown>
      return {
        logicalSlideIndex: item.logicalSlideIndex as number,
        firstPageIndex: item.firstPageIndex as number,
        lastPageIndex: item.lastPageIndex as number,
        subslideCount: item.subslideCount as number,
        canAddSubslide: item.canAddSubslide as boolean,
        canDuplicate: item.canDuplicate as boolean,
        canDelete: item.canDelete as boolean,
        canMoveEarlier: item.canMoveEarlier as boolean,
        canMoveLater: item.canMoveLater as boolean,
        outlineKind:
          item.outlineKind as SlideDeckInspection['logicalSlides'][number]['outlineKind'],
        ...(typeof item.title === 'string' ? { title: item.title } : {}),
        ...(item.range
          ? {
              range: convertSourceRangeFromUtf8Offsets(
                workspace,
                item.range as SourceRange
              )
            }
          : {}),
        ...(item.entryCaret
          ? {
              entryCaret: convertSourceRangeFromUtf8Offsets(
                workspace,
                item.entryCaret as SourceRange
              )
            }
          : {})
      }
    })
  }
}

export function expectSlideConstructors(response: unknown): SlideConstructorInsertion[] {
  if (!isRecord(response) || !Array.isArray(response.slideConstructors)) {
    throw new Error('Tinymist sidecar response did not include slide constructors')
  }
  return response.slideConstructors.map((value) => {
    if (
      !isRecord(value) ||
      typeof value.label !== 'string' ||
      value.label.length === 0 ||
      typeof value.source !== 'string' ||
      !isNonNegativeInteger(value.selectionStartOffset) ||
      !isNonNegativeInteger(value.selectionEndOffset) ||
      value.selectionStartOffset > value.selectionEndOffset ||
      value.selectionEndOffset > new TextEncoder().encode(value.source).byteLength
    ) {
      throw new Error('Tinymist sidecar returned an invalid slide constructor')
    }
    const selectionStartOffset = utf8OffsetToUtf16Offset(
      value.source,
      value.selectionStartOffset
    )
    const selectionEndOffset = utf8OffsetToUtf16Offset(
      value.source,
      value.selectionEndOffset
    )
    if (selectionStartOffset > selectionEndOffset) {
      throw new Error('Tinymist sidecar returned a reversed slide constructor selection')
    }
    return {
      label: value.label,
      source: value.source,
      selectionStartOffset,
      selectionEndOffset
    }
  })
}

function isSlidePageInspection(value: unknown): boolean {
  return isRecord(value) &&
    isNonNegativeInteger(value.pageIndex) &&
    isNonNegativeInteger(value.logicalSlideIndex) &&
    isNonNegativeInteger(value.overlayIndex) &&
    (value.title === undefined || typeof value.title === 'string') &&
    (value.speakerNote === undefined || typeof value.speakerNote === 'string')
}

function isSlideLogicalInspection(value: unknown): boolean {
  return isRecord(value) &&
    isNonNegativeInteger(value.logicalSlideIndex) &&
    isNonNegativeInteger(value.firstPageIndex) &&
    isNonNegativeInteger(value.lastPageIndex) &&
    value.firstPageIndex <= value.lastPageIndex &&
    isPositiveInteger(value.subslideCount) &&
    typeof value.canAddSubslide === 'boolean' &&
    typeof value.canDuplicate === 'boolean' &&
    typeof value.canDelete === 'boolean' &&
    typeof value.canMoveEarlier === 'boolean' &&
    typeof value.canMoveLater === 'boolean' &&
    SLIDE_OUTLINE_KINDS.includes(
      value.outlineKind as (typeof SLIDE_OUTLINE_KINDS)[number]
    ) &&
    (value.title === undefined || typeof value.title === 'string') &&
    (value.range === undefined || isRecord(value.range)) &&
    (value.entryCaret === undefined || isRecord(value.entryCaret))
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
