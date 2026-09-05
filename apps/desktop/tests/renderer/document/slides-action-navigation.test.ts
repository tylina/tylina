import { describe, expect, test } from 'vitest'
import type { SlideDeckInspection } from '@tylina/document-intelligence'

import { resolveSlideActionPageFocus } from '../../../../../packages/editor/src/document/slides-action-navigation'

describe('Slides structural action navigation', () => {
  test('focuses a newly inserted logical slide', () => {
    const before = inspection([
      { overlays: [0], title: 'First' },
      { overlays: [0], title: 'Later' }
    ])
    const after = inspection([
      { overlays: [0], title: 'First' },
      { overlays: [0], title: 'Inserted' },
      { overlays: [0], title: 'Later' }
    ])

    expect(resolveSlideActionPageFocus({
      action: {
        kind: 'insert',
        insertionKind: 'slide',
        afterLogicalSlideIndex: 0
      },
      before,
      after,
      currentPageIndex: 0
    })).toEqual({ pageIndex: 1 })
  })

  test('focuses the previous logical slide after deletion', () => {
    const before = inspection([
      { overlays: [0], title: 'First' },
      { overlays: [0, 1], title: 'Deleted' },
      { overlays: [0], title: 'Later' }
    ])
    const after = inspection([
      { overlays: [0], title: 'First' },
      { overlays: [0], title: 'Later' }
    ])

    expect(resolveSlideActionPageFocus({
      action: { kind: 'delete', logicalSlideIndex: 1 },
      before,
      after,
      currentPageIndex: 2
    })).toEqual({ pageIndex: 0 })
  })

  test('focuses the next logical slide when deleting the first slide', () => {
    const before = inspection([
      { overlays: [0], title: 'Deleted' },
      { overlays: [0], title: 'Next' }
    ])
    const after = inspection([{ overlays: [0], title: 'Next' }])

    expect(resolveSlideActionPageFocus({
      action: { kind: 'delete', logicalSlideIndex: 0 },
      before,
      after,
      currentPageIndex: 0
    })).toEqual({ pageIndex: 0 })
  })

  test('focuses the first physical page of a newly added subslide', () => {
    const before = inspection([
      { overlays: [0, 0], title: 'Animated overflow' }
    ])
    const after = inspection([
      { overlays: [0, 0, 1, 1], title: 'Animated overflow' }
    ])

    expect(resolveSlideActionPageFocus({
      action: { kind: 'insertSubslide', logicalSlideIndex: 0 },
      before,
      after,
      currentPageIndex: 1
    })).toEqual({ pageIndex: 2 })
  })

  test('keeps the same overflow page while its whole logical slide moves', () => {
    const before = inspection([
      { overlays: [0, 1], title: 'Animated' },
      { overlays: [0, 0], title: 'Overflow' },
      { overlays: [0], title: 'Later' }
    ])
    const after = inspection([
      { overlays: [0, 0], title: 'Overflow' },
      { overlays: [0, 1], title: 'Animated' },
      { overlays: [0], title: 'Later' }
    ])

    expect(resolveSlideActionPageFocus({
      action: {
        kind: 'move',
        logicalSlideIndex: 1,
        targetLogicalSlideIndex: 0,
        position: 'before'
      },
      before,
      after,
      currentPageIndex: 3
    })).toEqual({ pageIndex: 1 })
  })

  test('focuses the moved slide when stale rendered feedback points at its neighbor', () => {
    const before = inspection([
      { overlays: [0], title: 'First' },
      { overlays: [0], title: 'Second' }
    ])
    const after = inspection([
      { overlays: [0], title: 'Second' },
      { overlays: [0], title: 'First' }
    ])

    expect(resolveSlideActionPageFocus({
      action: {
        kind: 'move',
        logicalSlideIndex: 0,
        targetLogicalSlideIndex: 1,
        position: 'after'
      },
      before,
      after,
      currentPageIndex: 1
    })).toEqual({ pageIndex: 1 })
  })

  test('focuses the matching subslide in a duplicated logical slide', () => {
    const before = inspection([
      { overlays: [0, 1], title: 'Animated' },
      { overlays: [0], title: 'Later' }
    ])
    const after = inspection([
      { overlays: [0, 1], title: 'Animated' },
      { overlays: [0, 1], title: 'Animated' },
      { overlays: [0], title: 'Later' }
    ])

    expect(resolveSlideActionPageFocus({
      action: { kind: 'duplicate', logicalSlideIndex: 0 },
      before,
      after,
      currentPageIndex: 1
    })).toEqual({ pageIndex: 3 })
  })
})

function inspection(
  slides: Array<{ overlays: number[]; title: string }>
): SlideDeckInspection {
  const pages: SlideDeckInspection['pages'] = []
  const logicalSlides: SlideDeckInspection['logicalSlides'] = []
  for (const [logicalSlideIndex, slide] of slides.entries()) {
    const firstPageIndex = pages.length
    for (const overlayIndex of slide.overlays) {
      pages.push({
        pageIndex: pages.length,
        logicalSlideIndex,
        overlayIndex,
        title: slide.title
      })
    }
    logicalSlides.push({
      logicalSlideIndex,
      firstPageIndex,
      lastPageIndex: pages.length - 1,
      subslideCount: Math.max(...slide.overlays) + 1,
      canAddSubslide: true,
      canDuplicate: true,
      canDelete: true,
      canMoveEarlier: logicalSlideIndex > 0,
      canMoveLater: logicalSlideIndex + 1 < slides.length,
      outlineKind: 'slide',
      title: slide.title,
      range: sourceRange(logicalSlideIndex * 20, logicalSlideIndex * 20 + 19)
    })
  }
  return {
    kind: 'touying',
    pages,
    logicalSlides,
    insertions: ['section', 'subsection', 'dividedSlide', 'slide'],
    supportsSpeakerNotes: true
  }
}

function sourceRange(startOffset: number, endOffset: number) {
  return {
    filePath: '/workspace/main.typ',
    start: {
      path: '/workspace/main.typ',
      offset: startOffset,
      line: 0,
      column: startOffset
    },
    end: {
      path: '/workspace/main.typ',
      offset: endOffset,
      line: 0,
      column: endOffset
    }
  }
}
