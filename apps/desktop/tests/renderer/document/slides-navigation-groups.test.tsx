// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useSlidesModeController } from '../../../../../packages/editor/src/document/slides-mode'
import { SlidesSidebar } from '../../../../../packages/editor/src/document/slides-sidebar'
import type {
  SlidesWorkspaceActions,
  SlidesWorkspaceModel
} from '../../../../../packages/editor/src/document/slides-workspace'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Slides page identity and logical groups', () => {
  test('prefers structural focus and follows every distinct external edit page', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <NavigationHarness
          feedbackPageIndex={1}
          pageFocusRequest={{ key: 'structure:1', pageIndex: 0 }}
        />
      )
    })
    expect(currentPage()).toBe('0')

    await act(async () => {
      root?.render(
        <NavigationHarness
          feedbackPageIndex={2}
          pageFocusRequest={{ key: 'structure:1', pageIndex: 0 }}
        />
      )
    })
    expect(currentPage()).toBe('0')

    await act(async () => {
      root?.render(
        <NavigationHarness
          feedbackPageIndex={1}
          pageFocusRequest={{ key: 'external:1', pageIndex: 1 }}
        />
      )
    })
    expect(currentPage()).toBe('1')

    await act(async () => {
      root?.render(
        <NavigationHarness
          feedbackPageIndex={1}
          pageFocusRequest={{ key: 'external:2', pageIndex: 0 }}
        />
      )
    })
    expect(currentPage()).toBe('0')
  })

  test('marks natural overflow and edits every physical page as one logical slide', async () => {
    const duplicate = vi.fn()
    const move = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(<GroupedSlidesSidebarHarness duplicate={duplicate} move={move} />)
    })

    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    expect(thumbnails).toHaveLength(3)
    expect(thumbnails[1].querySelector('.slidesSidebarOverflowBadge')?.textContent)
      .toContain('1/2')
    expect(thumbnails[2].querySelector('.slidesSidebarOverflowBadge')?.textContent)
      .toContain('2/2')

    await act(async () => thumbnails[2].click())
    await pressKey(thumbnails[2], 'd', { metaKey: true })
    expect(duplicate).toHaveBeenCalledWith(1, 2)

    vi.spyOn(thumbnails[0], 'getBoundingClientRect').mockReturnValue({
      top: 10,
      bottom: 110,
      height: 100,
      left: 0,
      right: 160,
      width: 160,
      x: 0,
      y: 10,
      toJSON: () => ({})
    })
    const dataTransfer = {
      dropEffect: 'none',
      effectAllowed: 'none',
      setData: vi.fn()
    }
    await act(async () => {
      thumbnails[2].dispatchEvent(createDragEvent('dragstart', dataTransfer, 30))
    })
    expect(Array.from(thumbnails).map((thumbnail) =>
      thumbnail.getAttribute('data-dragging'))).toEqual(['false', 'true', 'true'])

    await act(async () => {
      thumbnails[0].dispatchEvent(createDragEvent('dragover', dataTransfer, 20))
      thumbnails[0].dispatchEvent(createDragEvent('drop', dataTransfer, 20))
    })
    expect(move).toHaveBeenCalledWith(1, 0, 'before', 2)
  })
})

const pages = [0, 1, 2].map((pageIndex) => ({
  pageIndex,
  pageSize: { width: 160, height: 90 },
  pageOffset: { x: 0, y: pageIndex * 95 },
  svg: ''
}))

function NavigationHarness({
  feedbackPageIndex,
  pageFocusRequest
}: {
  feedbackPageIndex: number | null
  pageFocusRequest: { key: string; pageIndex: number } | null
}) {
  const controller = useSlidesModeController({
    enabled: true,
    pages: pages.slice(0, 2),
    feedbackPageIndex,
    pageFocusRequest
  })
  return <output data-testid="current-slide-page">{controller.currentPage?.pageIndex}</output>
}

function GroupedSlidesSidebarHarness({
  duplicate,
  move
}: {
  duplicate: SlidesWorkspaceActions['duplicate']
  move: SlidesWorkspaceActions['move']
}) {
  const navigation = useSlidesModeController({
    enabled: true,
    pages,
    feedbackPageIndex: null
  })
  const actions: SlidesWorkspaceActions = {
    discoverConstructors: vi.fn(),
    copySource: vi.fn(() => '== Slide\n\nBody'),
    insert: vi.fn(),
    insertConstructor: vi.fn(),
    addSubslide: vi.fn(),
    duplicate,
    delete: vi.fn(),
    move,
    setSpeakerNote: vi.fn(async () => false)
  }
  const model = {
    navigation,
    inspection: {
      kind: 'touying',
      pages: [
        { pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0, title: 'First' },
        { pageIndex: 1, logicalSlideIndex: 1, overlayIndex: 0, title: 'Overflow' },
        { pageIndex: 2, logicalSlideIndex: 1, overlayIndex: 0, title: 'Overflow' }
      ],
      logicalSlides: [
        {
          logicalSlideIndex: 0,
          firstPageIndex: 0,
          lastPageIndex: 0,
          subslideCount: 1,
          canAddSubslide: false,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: false,
          canMoveLater: true,
          outlineKind: 'slide',
          title: 'First',
          range: sourceRange(0, 20)
        },
        {
          logicalSlideIndex: 1,
          firstPageIndex: 1,
          lastPageIndex: 2,
          subslideCount: 1,
          canAddSubslide: true,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: true,
          canMoveLater: false,
          outlineKind: 'slide',
          title: 'Overflow',
          range: sourceRange(20, 50)
        }
      ],
      insertions: ['section', 'subsection', 'dividedSlide', 'slide'],
      supportsSpeakerNotes: true
    },
    stage: 'ready',
    issue: null,
    busy: false,
    constructors: {
      stage: 'idle',
      items: [],
      afterLogicalSlideIndex: undefined
    },
    thumbnails: {
      lastError: null,
      pages: new Map(),
      rendererAttached: true,
      setDemand: vi.fn(),
      attachRenderer: vi.fn()
    },
    actions
  } as unknown as SlidesWorkspaceModel

  return <SlidesSidebar model={model} />
}

function sourceRange(startOffset: number, endOffset: number) {
  return {
    filePath: '/workspace/main.typ',
    start: {
      path: '/workspace/main.typ',
      line: 0,
      column: startOffset,
      offset: startOffset
    },
    end: {
      path: '/workspace/main.typ',
      line: 0,
      column: endOffset,
      offset: endOffset
    }
  }
}

function currentPage(): string | null {
  return container?.querySelector('[data-testid="current-slide-page"]')?.textContent ?? null
}

function createDragEvent(
  type: 'dragstart' | 'dragover' | 'drop',
  dataTransfer: object,
  clientY: number
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    clientY: { value: clientY },
    dataTransfer: { value: dataTransfer }
  })
  return event
}

async function pressKey(
  target: Element,
  key: string,
  options: KeyboardEventInit = {}
): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key,
      ...options
    }))
  })
}
