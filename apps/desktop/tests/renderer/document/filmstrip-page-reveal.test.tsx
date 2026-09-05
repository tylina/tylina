// @vitest-environment happy-dom

import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SourceRange } from '@tylina/document-intelligence'

import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'
import { SlidesSidebar } from '../../../../../packages/editor/src/document/slides-sidebar'
import { useSlidesModeController, type SlidesModePageFocusRequest } from
  '../../../../../packages/editor/src/document/slides-mode'
import type { SlidesWorkspaceModel } from
  '../../../../../packages/editor/src/document/slides-workspace'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.restoreAllMocks()
  root = null
  container = null
})

describe('Document filmstrip page reveal', () => {
  test('centers the physical page without moving the source caret', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
      .mockImplementation(() => undefined)
    const onNavigateToSource = vi.fn()
    const focusSourceEntry = vi.fn()
    await render(<Harness
      focusSourceEntry={focusSourceEntry}
      onNavigateToSource={onNavigateToSource}
    />)
    scrollIntoView.mockClear()

    const thumbnails = container!.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    await act(async () => thumbnails[1].click())

    const secondPage = container!.querySelector<HTMLElement>(
      '.typstPage[data-page-index="1"]'
    )
    const pageRevealCall = scrollIntoView.mock.calls.find((_, index) =>
      scrollIntoView.mock.instances[index] === secondPage
    )
    expect(pageRevealCall).toEqual([{ block: 'center', inline: 'nearest' }])
    expect(onNavigateToSource).not.toHaveBeenCalled()
    expect(focusSourceEntry).not.toHaveBeenCalled()
  })

  test('reveals a structurally inserted page outside Slides Mode', async () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
      .mockImplementation(() => undefined)
    await render(<Harness />)
    scrollIntoView.mockClear()

    await render(<Harness pageFocusRequest={{ key: 'insert:1', pageIndex: 1 }} />)

    const secondPage = container!.querySelector<HTMLElement>(
      '.typstPage[data-page-index="1"]'
    )
    expect(scrollIntoView.mock.calls.some((call, index) =>
      scrollIntoView.mock.instances[index] === secondPage &&
      typeof call[0] === 'object' && call[0]?.block === 'center'
    )).toBe(true)
  })
})

async function render(element: ReactElement): Promise<void> {
  if (!container) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  }
  await act(async () => root?.render(element))
}

function Harness({
  focusSourceEntry = vi.fn(),
  onNavigateToSource = vi.fn(),
  pageFocusRequest = null
}: {
  focusSourceEntry?: (pageIndex: number, range: SourceRange) => void
  onNavigateToSource?: (range: SourceRange) => void
  pageFocusRequest?: SlidesModePageFocusRequest | null
}) {
  const navigation = useSlidesModeController({
    enabled: false,
    pages,
    feedbackPageIndex: null,
    pageFocusRequest
  })
  const model: SlidesWorkspaceModel = {
    navigation,
    inspection: {
      kind: 'touying',
      pages: pages.map((page) => ({
        pageIndex: page.pageIndex,
        logicalSlideIndex: page.pageIndex,
        overlayIndex: 0,
        title: `Slide ${page.pageIndex + 1}`
      })),
      logicalSlides: pages.map((page) => ({
        logicalSlideIndex: page.pageIndex,
        firstPageIndex: page.pageIndex,
        lastPageIndex: page.pageIndex,
        subslideCount: 1,
        canAddSubslide: false,
        canDuplicate: false,
        canDelete: false,
        canMoveEarlier: false,
        canMoveLater: false,
        outlineKind: 'slide',
        title: `Slide ${page.pageIndex + 1}`,
        entryCaret: sourceRange(page.pageIndex * 10)
      })),
      insertions: [],
      supportsSpeakerNotes: false
    },
    stage: 'ready',
    issue: null,
    busy: false,
    constructors: { stage: 'idle', items: [], afterLogicalSlideIndex: undefined },
    thumbnails: {
      lastError: null,
      pages: new Map(),
      rendererAttached: true,
      setDemand: vi.fn(),
      attachRenderer: vi.fn()
    },
    focusSourceEntry
  }
  return (
    <>
      <SlidesSidebar model={model} onNavigateToSource={onNavigateToSource} />
      <PreviewPane
        svgPages={pages}
        slidesModeController={navigation}
        slidesWorkspace={model}
        documentWhitespaceHint={null}
        whitespaceHintDisplay={null}
        selectedRenderedPositions={[]}
        selectedRenderedSelectionBoxes={[]}
        sourceLensDraft={null}
        canCommitSourceLensDraft={false}
        canOpenSourceLens={false}
        sourceLensLanguageContext={null}
        isSourceLensLanguageServiceDocumentSynced={false}
        sourceEditorLanguageServiceSession={null}
        sourceEditorDiagnosticMarkers={[]}
        previewKind="typst"
        compileStatus="success"
        compileError={null}
      />
    </>
  )
}

const pages = [0, 1].map((pageIndex) => ({
  pageIndex,
  pageSize: { width: 160, height: 90 },
  pageOffset: { x: 0, y: pageIndex * 95 },
  svg: ''
}))

function sourceRange(offset: number): SourceRange {
  return {
    filePath: '/workspace/main.typ',
    start: { path: '/workspace/main.typ', line: offset, column: 0, offset },
    end: { path: '/workspace/main.typ', line: offset, column: 0, offset }
  }
}
