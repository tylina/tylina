import { describe, expect, test } from 'vitest'
import type { SlideDeckInspection } from '@tylina/document-intelligence'

import { inspectSlidePageSequence } from '../../../../../packages/editor/src/document/slides-page-semantics'

describe('Slides physical page semantics', () => {
  test('separates animation subslides from natural overflow pages', () => {
    const inspection = {
      pages: [0, 0, 1, 1, 1].map((overlayIndex, pageIndex) => ({
        pageIndex,
        logicalSlideIndex: 0,
        overlayIndex
      })),
      logicalSlides: [{
        logicalSlideIndex: 0,
        firstPageIndex: 0,
        lastPageIndex: 4,
        subslideCount: 2,
        canAddSubslide: true,
        outlineKind: 'slide' as const
      }]
    } as SlideDeckInspection

    expect(inspectSlidePageSequence(inspection, 1)).toEqual({
      subslideIndex: 0,
      subslideCount: 2,
      overflowIndex: 1,
      overflowCount: 2
    })
    expect(inspectSlidePageSequence(inspection, 3)).toEqual({
      subslideIndex: 1,
      subslideCount: 2,
      overflowIndex: 1,
      overflowCount: 3
    })
  })
})
