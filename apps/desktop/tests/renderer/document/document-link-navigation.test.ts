import { describe, expect, test, vi } from 'vitest'

import {
  createDocumentLinkScrollDestination,
  followDocumentLinkTarget
} from '../../../../../packages/editor/src/document/use-document-link-navigation'

describe('Document link navigation', () => {
  test('converts a compiled page position into an exact centered document scroll', () => {
    expect(createDocumentLinkScrollDestination({
      target: { kind: 'position', pageIndex: 2, x: 50, y: 100 },
      pageRect: { left: 200, top: 900, width: 400, height: 600 },
      pageSize: { width: 200, height: 300 },
      surfaceRect: { left: 100, top: 50 },
      surfaceScroll: { left: 20, top: 300 },
      viewportSize: { width: 500, height: 700 }
    })).toEqual({
      left: 0,
      top: 1000
    })
  })

  test('uses the Slides controller for internal link targets', () => {
    const jumpToOrdinal = vi.fn()
    followDocumentLinkTarget({
      target: { kind: 'position', pageIndex: 4, x: 20, y: 30 },
      documentSurface: null,
      pages: [
        { pageIndex: 2, pageSize: { width: 100, height: 100 } },
        { pageIndex: 4, pageSize: { width: 100, height: 100 } }
      ],
      slidesModeController: {
        enabled: true,
        pages: [],
        currentOrdinal: 0,
        currentPage: null,
        pageCount: 2,
        pageRevealRequest: null,
        applyPageAction: vi.fn(),
        jumpToOrdinal
      }
    })

    expect(jumpToOrdinal).toHaveBeenCalledWith(1)
  })
})
