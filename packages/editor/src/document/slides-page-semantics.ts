import type { SlideDeckInspection } from '@tylina/document-intelligence'

export interface SlidePageSequence {
  subslideIndex: number
  subslideCount: number
  overflowIndex: number
  overflowCount: number
}

export function inspectSlidePageSequence(
  inspection: SlideDeckInspection | null,
  pageIndex: number
): SlidePageSequence {
  const page = inspection?.pages.find((candidate) => candidate.pageIndex === pageIndex)
  const logicalSlide = page
    ? inspection?.logicalSlides[page.logicalSlideIndex]
    : undefined
  const pagesInSubslide = page
    ? inspection?.pages.filter((candidate) =>
        candidate.logicalSlideIndex === page.logicalSlideIndex &&
        candidate.overlayIndex === page.overlayIndex
      ) ?? []
    : []
  return {
    subslideIndex: page?.overlayIndex ?? 0,
    subslideCount: logicalSlide?.subslideCount ?? 1,
    overflowIndex: Math.max(0, pagesInSubslide.findIndex(
      (candidate) => candidate.pageIndex === pageIndex
    )),
    overflowCount: Math.max(1, pagesInSubslide.length)
  }
}
