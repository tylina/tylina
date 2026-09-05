import { describe, expect, test } from 'vitest'

import { createDocumentPointerEndAction } from '../../../../../packages/editor/src/document/pointer-interaction'

const anchor = {
  clientPoint: { x: 120, y: 140 },
  shiftKey: false,
  renderGeneration: 7,
  sourceRevision: 3
}

describe('document pointer interaction', () => {
  test('ignores a pointer up that was not started by the document page', () => {
    expect(
      createDocumentPointerEndAction({
        anchor: null,
        point: { clientPoint: { x: 122, y: 141 }, shiftKey: false },
        currentRenderGeneration: 8,
        currentSourceRevision: 3,
        hasSelectedSourceRange: true
      })
    ).toBe('ignore')
  })

  test('keeps a click active when an anchor preview render completes before pointer up', () => {
    expect(
      createDocumentPointerEndAction({
        anchor,
        point: { clientPoint: { x: 122, y: 141 }, shiftKey: false },
        currentRenderGeneration: 8,
        currentSourceRevision: 3,
        hasSelectedSourceRange: true
      })
    ).toBe('click')
  })

  test('does not apply a stale drag selection after an anchor preview render changes pages', () => {
    expect(
      createDocumentPointerEndAction({
        anchor,
        point: { clientPoint: { x: 150, y: 180 }, shiftKey: false },
        currentRenderGeneration: 8,
        currentSourceRevision: 3,
        hasSelectedSourceRange: true
      })
    ).toBe('ignore')
  })

  test('does not route clicks across a real source revision change', () => {
    expect(
      createDocumentPointerEndAction({
        anchor,
        point: { clientPoint: { x: 122, y: 141 }, shiftKey: false },
        currentRenderGeneration: 8,
        currentSourceRevision: 4,
        hasSelectedSourceRange: true
      })
    ).toBe('ignore')
  })
})
