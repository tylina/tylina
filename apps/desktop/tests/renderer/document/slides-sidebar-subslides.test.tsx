// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'

import { useSlidesModeController } from '../../../src/renderer/src/document/slides-mode'
import {
  SlidesSidebar,
  type SlidesSidebarModel
} from '../../../src/renderer/src/document/slides-sidebar'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Slides filmstrip subslide badges', () => {
  test('does not turn physical overflow pages into animation steps', async () => {
    await renderSidebar([0, 0], 1)

    expect(container!.querySelectorAll('.slidesSidebarThumbnail')).toHaveLength(2)
    expect(container!.querySelector('.slidesSidebarOverlayBadge')).toBeNull()
  })

  test('shows compiled subslide identity across overflow pages', async () => {
    await renderSidebar([0, 0, 1], 2)

    expect(Array.from(container!.querySelectorAll('.slidesSidebarOverlayBadge')).map(
      (badge) => badge.textContent
    )).toEqual(['1/2', '1/2', '2/2'])
  })
})

async function renderSidebar(overlayIndices: number[], subslideCount: number): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(<Harness overlayIndices={overlayIndices} subslideCount={subslideCount} />)
  })
}

function Harness({
  overlayIndices,
  subslideCount
}: {
  overlayIndices: number[]
  subslideCount: number
}) {
  const pages = overlayIndices.map((_, pageIndex) => ({
    pageIndex,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: pageIndex * 95 },
    svg: ''
  }))
  const navigation = useSlidesModeController({
    enabled: true,
    pages,
    feedbackPageIndex: null
  })
  const model: SlidesSidebarModel = {
    navigation,
    inspection: {
      kind: 'touying',
      pages: overlayIndices.map((overlayIndex, pageIndex) => ({
        pageIndex,
        logicalSlideIndex: 0,
        overlayIndex,
        title: 'Animated slide'
      })),
      logicalSlides: [{
        logicalSlideIndex: 0,
        firstPageIndex: 0,
        lastPageIndex: pages.length - 1,
        subslideCount,
        canAddSubslide: false,
        outlineKind: 'slide',
        title: 'Animated slide'
      }],
      insertions: ['heading'],
      supportsSpeakerNotes: true
    },
    stage: 'ready',
    issue: null,
    busy: false,
    constructors: { stage: 'idle', items: [], afterLogicalSlideIndex: undefined },
    thumbnails: {
      lastError: null,
      pages: new Map(),
      rendererAttached: false,
      setDemand: () => undefined,
      attachRenderer: () => undefined
    }
  }
  return <SlidesSidebar model={model} />
}
