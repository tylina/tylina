// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SourceRange } from '@tylina/document-intelligence'

import { useSlidesModeController } from '../../../../../packages/editor/src/document/slides-mode'
import {
  SlidesSidebar,
  type SlidesSidebarModel
} from '../../../../../packages/editor/src/document/slides-sidebar'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  vi.restoreAllMocks()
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

  test('places the source caret at the provider-owned slide entry when activated', async () => {
    const onNavigateToSource = vi.fn()
    const focusSourceEntry = vi.fn()
    await renderSidebar([0], 1, { focusSourceEntry, onNavigateToSource })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.slidesSidebarThumbnail')?.click()
    })

    expect(focusSourceEntry).toHaveBeenCalledWith(0, slideEntryCaret)
    expect(onNavigateToSource).toHaveBeenCalledWith(slideEntryCaret)
  })

  test('does not let delayed document feedback steal a manually browsed filmstrip', async () => {
    const scrollIntoView = vi
      .spyOn(HTMLElement.prototype, 'scrollIntoView')
      .mockImplementation(() => undefined)
    await renderSidebar([0, 0], 1, undefined, 0)
    scrollIntoView.mockClear()

    await act(async () => {
      container!.querySelector('.slidesSidebarList')?.dispatchEvent(
        new Event('scroll', { bubbles: true })
      )
      root?.render(
        <Harness overlayIndices={[0, 0]} subslideCount={1} feedbackPageIndex={1} />
      )
    })

    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(
      container!.querySelector('.slidesSidebarThumbnail[aria-current="page"]')
        ?.getAttribute('data-page-index')
    ).toBe('1')
  })
})

const slideEntryCaret: SourceRange = {
  filePath: '/workspace/main.typ',
  start: { path: '/workspace/main.typ', line: 2, column: 7, offset: 27 },
  end: { path: '/workspace/main.typ', line: 2, column: 7, offset: 27 }
}

async function renderSidebar(
  overlayIndices: number[],
  subslideCount: number,
  navigation?: {
    focusSourceEntry: (pageIndex: number, range: SourceRange) => void
    onNavigateToSource: (range: SourceRange) => void
  },
  feedbackPageIndex: number | null = null
): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <Harness
        overlayIndices={overlayIndices}
        subslideCount={subslideCount}
        sourceNavigation={navigation}
        feedbackPageIndex={feedbackPageIndex}
      />
    )
  })
}

function Harness({
  overlayIndices,
  subslideCount,
  sourceNavigation,
  feedbackPageIndex = null
}: {
  overlayIndices: number[]
  subslideCount: number
  sourceNavigation?: {
    focusSourceEntry: (pageIndex: number, range: SourceRange) => void
    onNavigateToSource: (range: SourceRange) => void
  }
  feedbackPageIndex?: number | null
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
    feedbackPageIndex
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
        canDuplicate: false,
        canDelete: false,
        canMoveEarlier: false,
        canMoveLater: false,
        outlineKind: 'slide',
        title: 'Animated slide',
        entryCaret: slideEntryCaret
      }],
      insertions: ['subsection'],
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
    },
    ...(sourceNavigation
      ? { focusSourceEntry: sourceNavigation.focusSourceEntry }
      : {})
  }
  return (
    <SlidesSidebar
      model={model}
      onNavigateToSource={sourceNavigation?.onNavigateToSource}
    />
  )
}
