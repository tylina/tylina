import type { SlideDeckInspection } from '@tylina/document-intelligence'

export function isSingleSubslideAddition({
  after,
  before,
  logicalSlideIndex
}: {
  after: SlideDeckInspection
  before: SlideDeckInspection
  logicalSlideIndex: number
}): boolean {
  if (
    after.kind !== before.kind ||
    after.logicalSlides.length !== before.logicalSlides.length ||
    logicalSlideIndex < 0 ||
    logicalSlideIndex >= before.logicalSlides.length
  ) return false

  return before.logicalSlides.every((slide, index) => {
    const candidate = after.logicalSlides[index]
    if (
      !candidate ||
      candidate.logicalSlideIndex !== slide.logicalSlideIndex ||
      candidate.outlineKind !== slide.outlineKind ||
      candidate.title !== slide.title
    ) return false
    if (index === logicalSlideIndex) {
      return candidate.subslideCount === slide.subslideCount + 1
    }
    return candidate.subslideCount === slide.subslideCount &&
      equalPhysicalSlideSemantics(before, after, index)
  })
}

function equalPhysicalSlideSemantics(
  before: SlideDeckInspection,
  after: SlideDeckInspection,
  logicalSlideIndex: number
): boolean {
  const beforePages = before.pages.filter(
    (page) => page.logicalSlideIndex === logicalSlideIndex
  )
  const afterPages = after.pages.filter(
    (page) => page.logicalSlideIndex === logicalSlideIndex
  )
  return beforePages.length === afterPages.length && beforePages.every((page, index) => {
    const candidate = afterPages[index]
    return candidate?.overlayIndex === page.overlayIndex &&
      candidate.title === page.title &&
      candidate.speakerNote === page.speakerNote &&
      candidate.speakerNoteSource === page.speakerNoteSource
  })
}
