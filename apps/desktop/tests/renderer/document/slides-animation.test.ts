import { describe, expect, test } from 'vitest'
import type { SlideDeckInspection } from '@tylina/document-intelligence'

import { isSingleSubslideAddition } from '../../../../../packages/editor/src/document/slides-animation'

describe('Slides Mode animation semantics', () => {
  test('accepts one new subslide even when the original subslide spans physical pages', () => {
    const before = inspection({ targetSubslides: 1, targetOverlays: [0, 0] })
    const after = inspection({ targetSubslides: 2, targetOverlays: [0, 0, 1] })

    expect(isSingleSubslideAddition({ before, after, logicalSlideIndex: 0 })).toBe(true)
  })

  test('does not confuse an extra physical overflow page with an animation step', () => {
    const before = inspection({ targetSubslides: 1, targetOverlays: [0, 0] })
    const after = inspection({ targetSubslides: 1, targetOverlays: [0, 0, 0] })

    expect(isSingleSubslideAddition({ before, after, logicalSlideIndex: 0 })).toBe(false)
  })

  test('rejects edits that also change a different logical slide', () => {
    const before = inspection({ targetSubslides: 1, targetOverlays: [0] })
    const after = inspection({
      targetSubslides: 2,
      targetOverlays: [0, 1],
      otherSubslides: 2,
      otherOverlays: [0, 1]
    })

    expect(isSingleSubslideAddition({ before, after, logicalSlideIndex: 0 })).toBe(false)
  })
})

function inspection({
  targetSubslides,
  targetOverlays,
  otherSubslides = 1,
  otherOverlays = [0]
}: {
  targetSubslides: number
  targetOverlays: number[]
  otherSubslides?: number
  otherOverlays?: number[]
}): SlideDeckInspection {
  const targetPages = targetOverlays.map((overlayIndex, pageIndex) => ({
    pageIndex,
    logicalSlideIndex: 0,
    overlayIndex,
    title: 'Animated'
  }))
  const otherStart = targetPages.length
  const otherPages = otherOverlays.map((overlayIndex, index) => ({
    pageIndex: otherStart + index,
    logicalSlideIndex: 1,
    overlayIndex,
    title: 'Other'
  }))
  return {
    kind: 'touying',
    pages: [...targetPages, ...otherPages],
    logicalSlides: [
      {
        logicalSlideIndex: 0,
        firstPageIndex: 0,
        lastPageIndex: Math.max(0, targetPages.length - 1),
        subslideCount: targetSubslides,
        canAddSubslide: true,
        canDuplicate: true,
        canDelete: true,
        canMoveEarlier: false,
        canMoveLater: true,
        outlineKind: 'slide',
        title: 'Animated'
      },
      {
        logicalSlideIndex: 1,
        firstPageIndex: otherStart,
        lastPageIndex: otherStart + Math.max(0, otherPages.length - 1),
        subslideCount: otherSubslides,
        canAddSubslide: true,
        canDuplicate: true,
        canDelete: true,
        canMoveEarlier: true,
        canMoveLater: false,
        outlineKind: 'slide',
        title: 'Other'
      }
    ],
    insertions: ['subsection', 'slide'],
    supportsSpeakerNotes: true
  }
}
