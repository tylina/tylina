// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState, createSourcePaneState } from
  '../../../../../packages/editor/src/editor/state'
import type { SlidesSidebarModel } from
  '../../../../../packages/editor/src/document/slides-sidebar'
import { WorkspaceSidebarTools, type WorkspaceSidebarTooling } from
  '../../../../../packages/editor/src/workspace/sidebar-tools'
import { WorkspaceSidebar } from '../../../../../packages/editor/src/workspace/sidebar-ui'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

describe('Slides Mode outline sidebar', () => {
  test('temporarily replaces the Outline tool and restores the prior tool on exit', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const tooling = createTooling()

    await act(async () => root?.render(<WorkspaceSidebarTools tooling={tooling} />))
    const labels = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.workspaceSidebarToolDock button'
    )).find((button) => button.textContent === 'Bib')!
    await act(async () => labels.click())
    await act(async () => container.querySelector<HTMLButtonElement>('.workspaceSidebarViewSwitch')!.click())
    expect(container.querySelector('.workspaceSidebarToolPanel')?.getAttribute('aria-label')).toBe('Labels')
    expect(activeTool(container)).toBe('bibliography')

    await act(async () => root?.render(
      <WorkspaceSidebarTools tooling={tooling} slides={createSlidesModel(true)} />
    ))
    expect(activeTool(container)).toBe('outline')
    expect(container.querySelector('.workspaceSidebarToolContent')
      ?.getAttribute('data-slides-mode')).toBe('true')
    expect(container.querySelector('[data-testid="slides-sidebar"]')).not.toBeNull()

    await act(async () => root?.render(
      <WorkspaceSidebarTools tooling={tooling} slides={createSlidesModel(false)} />
    ))
    expect(activeTool(container)).toBe('bibliography')
    expect(container.querySelector('.workspaceSidebarToolPanel')?.getAttribute('aria-label')).toBe('Labels')
    expect(container.querySelector('[data-testid="slides-sidebar"]')).toBeNull()
  })

  test('keeps workspace and files as the only primary sidebar views', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <WorkspaceSidebar
        model={{ isCollapsed: false, recentEntries: [], workspaces: [] }}
        onRequestOpenItem={vi.fn()}
        onCreateDraft={vi.fn()}
        onOpenRecentEntry={vi.fn()}
        onDeleteRecentEntry={vi.fn()}
        onOpenSourceFile={vi.fn()}
        onSwitchMainFile={vi.fn()}
        tooling={createTooling()}
        slides={createSlidesModel(true)}
      />
    ))

    expect(container.querySelector('.workspaceSidebarBody')
      ?.getAttribute('data-sidebar-view')).toBe('workspaces')
    expect(container.querySelector('.workspaceSidebarBody > .slidesSidebar')).toBeNull()
    expect(container.querySelector(
      '.workspaceSidebarToolContent[data-slides-mode="true"] .slidesSidebar'
    )).not.toBeNull()
  })

  test('lets each mode explicitly switch the Outline tool presentation', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const onOutlineViewChange = vi.fn()
    const tooling = createTooling()

    await act(async () => root?.render(
      <WorkspaceSidebarTools
        tooling={tooling}
        slides={createSlidesModel(true)}
        outlineView="outline"
        onOutlineViewChange={onOutlineViewChange}
      />
    ))
    expect(container.querySelector('[data-testid="slides-sidebar"]')).toBeNull()
    const showThumbnails = container.querySelector<HTMLButtonElement>(
      '[aria-label="Show slide thumbnails"]'
    )!
    await act(async () => showThumbnails.click())
    expect(onOutlineViewChange).toHaveBeenCalledWith('thumbnails')

    await act(async () => root?.render(
      <WorkspaceSidebarTools
        tooling={tooling}
        slides={createSlidesModel(true)}
        outlineView="thumbnails"
        onOutlineViewChange={onOutlineViewChange}
      />
    ))
    expect(container.querySelector('[data-testid="slides-sidebar"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="Show document outline"]')).not.toBeNull()
  })

  test('can show slide thumbnails from the normal Document mode Outline tool', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <WorkspaceSidebarTools
        tooling={createTooling()}
        slides={createSlidesModel(false)}
        outlineView="thumbnails"
        onOutlineViewChange={vi.fn()}
      />
    ))
    const outline = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.workspaceSidebarToolDock button'
    )).find((button) => button.textContent === 'Outline')!
    await act(async () => outline.click())

    expect(container.querySelector('[data-testid="slides-sidebar"]')).not.toBeNull()
    expect(container.querySelector('.workspaceSidebarToolContent')
      ?.getAttribute('data-outline-view')).toBe('thumbnails')
  })

  test('keeps filmstrip keyboard ownership while projecting a Slides entry caret', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const tooling = createTooling()
    const slides = createSlidesModel(true)
    const entryCaret = {
      filePath: tooling.workspace.mainFilePath,
      start: {
        path: tooling.workspace.mainFilePath,
        line: 1,
        column: 0,
        offset: 10
      },
      end: {
        path: tooling.workspace.mainFilePath,
        line: 1,
        column: 0,
        offset: 10
      }
    }
    slides.inspection!.logicalSlides[0]!.entryCaret = entryCaret

    await act(async () => root?.render(
      <WorkspaceSidebarTools tooling={tooling} slides={slides} />
    ))
    const thumbnail = container.querySelector<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )!
    thumbnail.focus()
    await act(async () => thumbnail.click())

    expect(tooling.onNavigate).toHaveBeenCalledWith(
      entryCaret.filePath,
      { start: 10, end: 10 },
      {
        preserveExactSelection: true,
        preserveDocumentPageCount: true,
        focusDocument: false
      }
    )
    expect(document.activeElement).toBe(thumbnail)
  })
})

function activeTool(container: HTMLElement): string | null {
  return container.querySelector('.workspaceSidebarToolContent')
    ?.getAttribute('data-tool') ?? null
}

function createTooling(): WorkspaceSidebarTooling {
  const state = createInitialEditorState('= Section\n== Slide\n')
  return {
    session: null,
    workspace: state.workspace,
    document: createSourcePaneState(state).document,
    bibliographyApi: undefined,
    documentNodesApi: undefined,
    bibliographyInsertionState: { stage: 'idle' },
    selectedDocumentSourceRange: null,
    onNavigate: vi.fn(),
    onInsertCitation: vi.fn(async () => undefined),
    onCopy: vi.fn(),
    onPreviewDocumentNode: vi.fn(),
    onPreviewDocumentNodeMove: vi.fn(async () => undefined),
    onCancelDocumentNodeMovePreview: vi.fn(),
    onMoveDocumentNode: vi.fn(async () => ({ status: 'noop' as const })),
    onChangeDocumentNodeHierarchy: vi.fn(async () => ({ status: 'noop' as const })),
    onDuplicateDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
    onInsertDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
    onOpenDocumentNodeLens: vi.fn(async () => ({ status: 'unavailable' as const }))
  }
}

function createSlidesModel(enabled: boolean): SlidesSidebarModel {
  const page = {
    pageIndex: 0,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: 0 },
    svg: ''
  }
  return {
    navigation: {
      enabled,
      pages: [page],
      currentOrdinal: 0,
      currentPage: page,
      pageCount: 1,
      pageRevealRequest: null,
      applyPageAction: vi.fn(),
      jumpToOrdinal: vi.fn()
    },
    inspection: {
      kind: 'touying',
      pages: [{ pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0, title: 'Slide' }],
      logicalSlides: [{
        logicalSlideIndex: 0,
        firstPageIndex: 0,
        lastPageIndex: 0,
        subslideCount: 1,
        canAddSubslide: false,
        canDuplicate: false,
        canDelete: false,
        canMoveEarlier: false,
        canMoveLater: false,
        outlineKind: 'slide',
        title: 'Slide'
      }],
      insertions: ['section', 'subsection', 'dividedSlide', 'slide'],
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
      setDemand: vi.fn(),
      attachRenderer: vi.fn()
    }
  }
}
