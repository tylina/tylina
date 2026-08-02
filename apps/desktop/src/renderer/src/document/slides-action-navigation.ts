import type {
  SlideDeckInspection,
  SlideEditAction
} from '@tylina/document-intelligence'

export interface SlideActionPageFocus {
  pageIndex: number
}

export function resolveSlideActionPageFocus({
  action,
  after,
  before,
  currentPageIndex
}: {
  action: SlideEditAction
  after: SlideDeckInspection
  before: SlideDeckInspection
  currentPageIndex: number | undefined
}): SlideActionPageFocus | null {
  if (before.kind !== after.kind) return null
  if (action.kind === 'move') {
    if (before.logicalSlides.length !== after.logicalSlides.length) return null
    const selectedPage = pageAt(before, currentPageIndex)
    const currentPage = selectedPage?.logicalSlideIndex === action.logicalSlideIndex
      ? selectedPage
      : firstPageOf(before, action.logicalSlideIndex)
    if (!currentPage) return null
    const order = reorderedLogicalSlideIndices({
      count: before.logicalSlides.length,
      logicalSlideIndex: action.logicalSlideIndex,
      targetLogicalSlideIndex: action.targetLogicalSlideIndex,
      position: action.position
    })
    const nextLogicalSlideIndex = order.indexOf(currentPage.logicalSlideIndex)
    return pageFocusAtMatchingPhysicalOrdinal({
      before,
      after,
      beforeLogicalSlideIndex: currentPage.logicalSlideIndex,
      afterLogicalSlideIndex: nextLogicalSlideIndex,
      currentPageIndex: currentPage.pageIndex
    })
  }
  if (action.kind === 'duplicate') {
    if (after.logicalSlides.length !== before.logicalSlides.length + 1) return null
    const currentPage = pageAt(before, currentPageIndex)
    const currentPageIndexInDuplicatedSlide = currentPage?.logicalSlideIndex ===
      action.logicalSlideIndex
      ? currentPage.pageIndex
      : firstPageOf(before, action.logicalSlideIndex)?.pageIndex
    return pageFocusAtMatchingPhysicalOrdinal({
      before,
      after,
      beforeLogicalSlideIndex: action.logicalSlideIndex,
      afterLogicalSlideIndex: action.logicalSlideIndex + 1,
      currentPageIndex: currentPageIndexInDuplicatedSlide
    })
  }
  return null
}

function reorderedLogicalSlideIndices({
  count,
  logicalSlideIndex,
  position,
  targetLogicalSlideIndex
}: {
  count: number
  logicalSlideIndex: number
  position: 'before' | 'after'
  targetLogicalSlideIndex: number
}): number[] {
  const order = Array.from({ length: count }, (_, index) => index)
  if (
    logicalSlideIndex < 0 || logicalSlideIndex >= count ||
    targetLogicalSlideIndex < 0 || targetLogicalSlideIndex >= count ||
    logicalSlideIndex === targetLogicalSlideIndex
  ) return []
  const [moved] = order.splice(logicalSlideIndex, 1)
  const targetInRemainder = order.indexOf(targetLogicalSlideIndex)
  if (moved === undefined || targetInRemainder < 0) return []
  order.splice(targetInRemainder + (position === 'after' ? 1 : 0), 0, moved)
  return order
}

function pageFocusAtMatchingPhysicalOrdinal({
  after,
  afterLogicalSlideIndex,
  before,
  beforeLogicalSlideIndex,
  currentPageIndex
}: {
  after: SlideDeckInspection
  afterLogicalSlideIndex: number
  before: SlideDeckInspection
  beforeLogicalSlideIndex: number
  currentPageIndex: number | undefined
}): SlideActionPageFocus | null {
  if (afterLogicalSlideIndex < 0 || currentPageIndex === undefined) return null
  const beforePages = pagesOf(before, beforeLogicalSlideIndex)
  const afterPages = pagesOf(after, afterLogicalSlideIndex)
  const physicalOrdinal = beforePages.findIndex(
    (page) => page.pageIndex === currentPageIndex
  )
  if (physicalOrdinal < 0 || afterPages.length === 0) return null
  const target = afterPages[Math.min(physicalOrdinal, afterPages.length - 1)]
  return target ? { pageIndex: target.pageIndex } : null
}

function firstPageOf(inspection: SlideDeckInspection, logicalSlideIndex: number) {
  return pagesOf(inspection, logicalSlideIndex)[0]
}

function pageAt(inspection: SlideDeckInspection, pageIndex: number | undefined) {
  return pageIndex === undefined
    ? undefined
    : inspection.pages.find((page) => page.pageIndex === pageIndex)
}

function pagesOf(inspection: SlideDeckInspection, logicalSlideIndex: number) {
  return inspection.pages.filter(
    (page) => page.logicalSlideIndex === logicalSlideIndex
  )
}
