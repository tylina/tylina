// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SlideConstructorInsertion } from '@tylina/document-intelligence'

import {
  SlidesModeControls,
  useSlidesModeController
} from '../../../src/renderer/src/document/slides-mode'
import { PreviewPane } from '../../../src/renderer/src/document/preview-pane'
import { SlidesSidebar } from '../../../src/renderer/src/document/slides-sidebar'
import type { SlidesWorkspaceActions } from '../../../src/renderer/src/document/slides-workspace'
import { createDeferred } from '../test-support/deferred'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const pages = [
  { pageIndex: 0, pageSize: { width: 160, height: 90 } },
  { pageIndex: 1, pageSize: { width: 160, height: 90 } },
  { pageIndex: 2, pageSize: { width: 160, height: 90 } }
]

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.unstubAllGlobals()
  root = null
  container = null
})

describe('Slides Mode document navigation', () => {
  test('mounts only the current interactive page over the fitted shared SVG viewport', async () => {
    const onKeyDown = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <PreviewPane
          svgPages={[
            {
              pageIndex: 0,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 20, y: 0 },
              svg: ''
            },
            {
              pageIndex: 1,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 20, y: 95 },
              svg: ''
            }
          ]}
          slidesModeEnabled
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
          onKeyDown={onKeyDown}
        />
      )
    })

    const surface = container.querySelector('[data-testid="document-preview"]')!
    expect(surface.getAttribute('data-slides-mode')).toBe('true')
    expect(surface.getAttribute('data-slides-page-index')).toBe('0')
    expect(container.querySelectorAll('.typstPage')).toHaveLength(1)
    expect(container.querySelector('.typstPage')?.getAttribute('data-page-index')).toBe('0')
    expect((container.querySelector('.typstIncrementalSvgRoot') as HTMLElement).style.left)
      .toBe('-12.5%')

    await pressKey(surface, 'ArrowRight')
    expect(onKeyDown).toHaveBeenCalledOnce()
    expect(surface.getAttribute('data-slides-page-index')).toBe('0')

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Next slide"]')?.click()
    })
    expect(surface.getAttribute('data-slides-page-index')).toBe('1')
    expect(container.querySelectorAll('.typstPage')).toHaveLength(1)
    expect(container.querySelector('.typstPage')?.getAttribute('data-page-index')).toBe('1')
  })

  test('follows changed document feedback but leaves control-only page changes alone', async () => {
    await renderHarness(1)
    expect(currentPage()).toBe('1')

    await pressKey(container!.querySelector('[data-testid="outside-control"]')!, 'ArrowRight')
    expect(currentPage()).toBe('1')

    const controls = container!.querySelector('[data-testid="slides-mode-controls"]')!
    await pressKey(controls, 'ArrowRight')
    expect(currentPage()).toBe('2')

    await renderHarness(1)
    expect(currentPage()).toBe('2')

    await renderHarness(0)
    expect(currentPage()).toBe('0')
  })

  test('uses Presenter page keys only inside the focused control and supports G jump', async () => {
    await renderHarness(0)
    const controls = container!.querySelector('[data-testid="slides-mode-controls"]')!

    await pressKey(controls, ' ')
    expect(currentPage()).toBe('1')
    await pressKey(controls, 'Enter')
    expect(currentPage()).toBe('2')
    await pressKey(controls, 'Home')
    expect(currentPage()).toBe('0')
    await pressKey(controls, 'End')
    expect(currentPage()).toBe('2')

    await pressKey(controls, 'g')
    const input = container!.querySelector<HTMLInputElement>('.slidesModePageJump input')!
    expect(input).not.toBeNull()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '2')
      input.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        data: '2',
        inputType: 'insertText'
      }))
    })
    await act(async () => {
      container!.querySelector('form')?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      )
    })
    expect(currentPage()).toBe('1')
  })

  test('keeps a focused navigation button usable after a held key reaches the page boundary', async () => {
    await renderHarness(0)
    const nextButton = container!.querySelector<HTMLButtonElement>(
      '[aria-label="Next slide"]'
    )!

    nextButton.focus()
    expect(document.activeElement).toBe(nextButton)

    await pressKey(nextButton, 'ArrowRight')
    await pressKey(nextButton, 'ArrowRight', true)
    await pressKey(nextButton, 'ArrowRight', true)
    expect(currentPage()).toBe('2')

    expect(nextButton.disabled).toBe(false)
    expect(nextButton.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(nextButton)

    await pressKey(document.activeElement!, 'ArrowLeft')
    expect(currentPage()).toBe('1')
    expect(document.activeElement).toBe(nextButton)

    const previousButton = container!.querySelector<HTMLButtonElement>(
      '[aria-label="Previous slide"]'
    )!
    previousButton.focus()
    await pressKey(previousButton, 'ArrowLeft')
    await pressKey(previousButton, 'ArrowLeft', true)
    expect(currentPage()).toBe('0')
    expect(previousButton.disabled).toBe(false)
    expect(previousButton.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(previousButton)

    await pressKey(document.activeElement!, 'ArrowRight')
    expect(currentPage()).toBe('1')
    expect(document.activeElement).toBe(previousButton)
  })

  test('enters Presenter from the current page and exits only from the focused controls', async () => {
    const onEnterPresenter = vi.fn()
    const onExit = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <Harness
          feedbackPageIndex={1}
          onEnterPresenter={onEnterPresenter}
          onExit={onExit}
        />
      )
    })

    const controls = container.querySelector('[data-testid="slides-mode-controls"]')!
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Present from this slide"]')?.click()
    })
    expect(onEnterPresenter).toHaveBeenLastCalledWith(1)

    await pressKey(controls, 'f')
    expect(onEnterPresenter).toHaveBeenLastCalledWith(1)
    expect(onEnterPresenter).toHaveBeenCalledTimes(2)

    await pressKey(container.querySelector('[data-testid="outside-control"]')!, 'Escape')
    expect(onExit).not.toHaveBeenCalled()
    await pressKey(controls, 'Escape')
    expect(onExit).toHaveBeenCalledOnce()
  })

  test('shares one current page between the thumbnail outline and the single-page canvas', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness />)
    })

    const surface = container.querySelector('[data-testid="document-preview"]')!
    expect(surface.getAttribute('data-slides-page-index')).toBe('0')
    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    await act(async () => thumbnails[1].click())
    expect(surface.getAttribute('data-slides-page-index')).toBe('1')
    expect(thumbnails[1].getAttribute('data-page-index')).toBe('1')
    expect(thumbnails[1].getAttribute('aria-current')).toBe('page')
  })

  test('uses roving focus for slide navigation and semantic keyboard reordering', async () => {
    const move = vi.fn()
    const duplicate = vi.fn()
    const deleteSlide = vi.fn()
    const actions = createSlidesActions({ move, duplicate, delete: deleteSlide })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={actions} />)
    })

    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    expect(Array.from(thumbnails).map((thumbnail) => thumbnail.tabIndex)).toEqual([0, -1])
    expect(Array.from(thumbnails).map((thumbnail) => thumbnail.getAttribute('aria-selected')))
      .toEqual(['true', 'false'])
    thumbnails[0].focus()
    await pressKey(thumbnails[0], 'ArrowDown')
    expect(document.activeElement).toBe(thumbnails[1])
    expect(thumbnails[1].getAttribute('aria-current')).toBe('page')

    await act(async () => {
      thumbnails[1].dispatchEvent(new KeyboardEvent('keydown', {
        altKey: true,
        bubbles: true,
        key: 'ArrowUp'
      }))
    })
    expect(move).toHaveBeenCalledWith(1, 0, 'before')

    await pressKey(thumbnails[1], 'd', false, { metaKey: true })
    expect(duplicate).toHaveBeenCalledWith(1)
    await pressKey(thumbnails[1], 'Delete')
    expect(deleteSlide).toHaveBeenCalledWith(1)
  })

  test('shows semantic Touying sections and speaker-note state in the filmstrip', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} withNote />)
    })

    expect(container.querySelector('.slidesSidebarSectionLabel')?.textContent).toContain('One')
    const first = container.querySelector<HTMLButtonElement>('.slidesSidebarThumbnail')!
    expect(first.getAttribute('data-outline-kind')).toBe('section')
    expect(first.getAttribute('aria-label')).toContain('Has speaker notes')
    expect(first.querySelector('.slidesSidebarNotesBadge')).not.toBeNull()
  })

  test('shares one viewport observer across every lazy slide thumbnail', async () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    let observerCount = 0
    let observerRoot: Element | Document | null = null
    vi.stubGlobal('IntersectionObserver', class {
      constructor(
        _callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit
      ) {
        observerCount += 1
        observerRoot = options?.root ?? null
      }

      observe = observe
      disconnect = disconnect
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} />)
    })

    expect(observerCount).toBe(1)
    expect(observerRoot).toBe(container.querySelector('.slidesSidebarList'))
    expect(observe).toHaveBeenCalledTimes(2)
    expect(container.querySelectorAll('.slidesSidebarPageFrame img')).toHaveLength(1)

    await act(async () => root?.unmount())
    root = null
    expect(disconnect).toHaveBeenCalledOnce()
  })

  test('discovers semantic document layouts after opening the immediate insert menu', async () => {
    const constructor: SlideConstructorInsertion = {
      label: 'canvas',
      source: '#canvas[Write here]',
      selectionStartOffset: '#canvas['.length,
      selectionEndOffset: '#canvas[Write here'.length
    }
    const discoverConstructors = vi.fn()
    const insertConstructor = vi.fn()
    const actions = createSlidesActions({ discoverConstructors, insertConstructor })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <SharedSlidesWorkspaceHarness
          actions={actions}
          constructors={{ stage: 'ready', items: [constructor] }}
        />
      )
    })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.slidesSidebarAdd')?.click()
    })
    expect(discoverConstructors).toHaveBeenCalledWith(0)
    expect(container.querySelector('.slidesSidebarInsertMenu')).not.toBeNull()
    const customButton = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarInsertMenu button'
    )).find((button) => button.textContent === 'canvas')
    await act(async () => customButton?.click())
    expect(insertConstructor).toHaveBeenCalledWith(constructor, 0)
    expect(document.activeElement).toBe(
      container.querySelector<HTMLButtonElement>('.slidesSidebarAdd')
    )
  })

  test('offers slide-level actions from the thumbnail context menu', async () => {
    const duplicate = vi.fn()
    const move = vi.fn()
    const actions: SlidesWorkspaceActions = {
      discoverConstructors: vi.fn(),
      insert: vi.fn(),
      insertConstructor: vi.fn(),
      duplicate,
      delete: vi.fn(),
      move,
      setSpeakerNote: vi.fn(async () => false)
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={actions} />)
    })

    const thumbnail = container.querySelector<HTMLButtonElement>('.slidesSidebarThumbnail')!
    await act(async () => {
      thumbnail.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 60
      }))
    })
    const duplicateButton = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarContextMenu button'
    )).find((button) => button.textContent?.includes('Duplicate slide'))
    expect(document.activeElement).toBe(
      container.querySelector<HTMLButtonElement>('.slidesSidebarContextMenu button:not(:disabled)')
    )
    await act(async () => duplicateButton?.click())
    expect(duplicate).toHaveBeenCalledWith(0)
    expect(document.activeElement).toBe(thumbnail)

    await act(async () => {
      thumbnail.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 60
      }))
    })
    const moveLaterButton = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarContextMenu button'
    )).find((button) => button.textContent?.includes('Move slide later'))
    await pressKey(document.activeElement!, 'm')
    expect(document.activeElement).toBe(moveLaterButton)
    await act(async () => moveLaterButton?.click())
    expect(move).toHaveBeenCalledWith(0, 1, 'after')

    thumbnail.focus()
    await pressKey(thumbnail, 'F10', false, { shiftKey: true })
    expect(container.querySelector('.slidesSidebarContextMenu')).not.toBeNull()
    await pressKey(document.activeElement!, 'Escape')
    expect(container.querySelector('.slidesSidebarContextMenu')).toBeNull()
    expect(document.activeElement).toBe(thumbnail)
  })

  test('uses the thumbnail midpoint as the semantic drag reorder boundary', async () => {
    const move = vi.fn()
    const actions: SlidesWorkspaceActions = {
      discoverConstructors: vi.fn(),
      insert: vi.fn(),
      insertConstructor: vi.fn(),
      duplicate: vi.fn(),
      delete: vi.fn(),
      move,
      setSpeakerNote: vi.fn(async () => false)
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={actions} />)
    })

    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    vi.spyOn(thumbnails[1], 'getBoundingClientRect').mockReturnValue({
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
      thumbnails[0].dispatchEvent(createDragEvent('dragstart', dataTransfer, 30))
      thumbnails[1].dispatchEvent(createDragEvent('dragover', dataTransfer, 85))
    })
    expect(thumbnails[1].getAttribute('data-drop-position')).toBe('after')
    await act(async () => {
      thumbnails[1].dispatchEvent(createDragEvent('drop', dataTransfer, 85))
    })
    expect(move).toHaveBeenCalledWith(0, 1, 'after')
  })

  test('shows existing Touying speaker notes by default and saves an edited draft', async () => {
    const setSpeakerNote = vi.fn(async () => true)
    const actions: SlidesWorkspaceActions = {
      discoverConstructors: vi.fn(),
      insert: vi.fn(),
      insertConstructor: vi.fn(),
      duplicate: vi.fn(),
      delete: vi.fn(),
      move: vi.fn(),
      setSpeakerNote
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={actions} withNote />)
    })

    const panel = container.querySelector('[data-testid="slides-speaker-notes"]')!
    expect(panel.getAttribute('data-expanded')).toBe('true')
    const editor = panel.querySelector<HTMLTextAreaElement>('textarea')!
    expect(editor.value).toBe('Original note.')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(editor, 'Edited note.')
      editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
    })
    const save = Array.from(panel.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.includes('Save'))!
    await act(async () => save.click())
    expect(setSpeakerNote).toHaveBeenCalledWith(0, 'Edited note.')

    await act(async () => {
      panel.querySelector<HTMLButtonElement>('[aria-label="Hide speaker notes"]')?.click()
    })
    expect(panel.getAttribute('data-expanded')).toBe('false')
  })

  test('retains an unsaved speaker-note draft across slide navigation', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} withNote />)
    })

    const editor = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="slides-speaker-notes"] textarea'
    )!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(editor, 'Unsaved note draft.')
      editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
    })
    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    await act(async () => thumbnails[1].click())
    await act(async () => thumbnails[0].click())

    expect(container.querySelector<HTMLTextAreaElement>(
      '[data-testid="slides-speaker-notes"] textarea'
    )?.value).toBe('Unsaved note draft.')
  })

  test('does not apply a completed note save to a newly active slide draft', async () => {
    const pendingSave = createDeferred<boolean>()
    const actions = createSlidesActions({
      setSpeakerNote: vi.fn(() => pendingSave.promise)
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={actions} withNote />)
    })

    const firstEditor = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="slides-speaker-notes"] textarea'
    )!
    await changeTextarea(firstEditor, 'Saving first note.')
    const save = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '[data-testid="slides-speaker-notes"] button'
    )).find((button) => button.textContent?.includes('Save'))!
    await act(async () => save.click())

    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    await act(async () => thumbnails[1].click())
    const add = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '[data-testid="slides-speaker-notes"] button'
    )).find((button) => button.textContent?.includes('Add notes'))!
    await act(async () => add.click())
    const secondEditor = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="slides-speaker-notes"] textarea'
    )!
    await changeTextarea(secondEditor, 'Second slide draft.')

    await act(async () => {
      pendingSave.resolve(true)
      await pendingSave.promise
    })

    expect(container.querySelector<HTMLTextAreaElement>(
      '[data-testid="slides-speaker-notes"] textarea'
    )?.value).toBe('Second slide draft.')
  })

  test('resizes the speaker-note pane with the keyboard', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} withNote />)
    })

    const panel = container.querySelector<HTMLElement>('[data-testid="slides-speaker-notes"]')!
    const separator = panel.querySelector<HTMLElement>('[role="separator"]')!
    expect(separator.getAttribute('aria-valuenow')).toBe('142')
    await pressKey(separator, 'ArrowUp')
    expect(panel.style.height).toBe('150px')
    expect(separator.getAttribute('aria-valuenow')).toBe('150')
  })
})

const workspacePages = [
  {
    pageIndex: 0,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: 0 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" />'
  },
  {
    pageIndex: 1,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: 95 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" />'
  }
]

function SharedSlidesWorkspaceHarness({
  actions,
  constructors = { stage: 'idle', items: [] },
  withNote = false
}: {
  actions?: SlidesWorkspaceActions
  constructors?: {
    stage: 'idle' | 'loading' | 'ready' | 'error'
    items: SlideConstructorInsertion[]
  }
  withNote?: boolean
}) {
  const controller = useSlidesModeController({
    enabled: true,
    pages: workspacePages,
    feedbackPageIndex: null
  })
  const model = {
    navigation: controller,
    inspection: {
      kind: 'touying' as const,
      pages: [
        {
          pageIndex: 0,
          logicalSlideIndex: 0,
          overlayIndex: 0,
          title: 'One',
          ...(withNote ? {
            speakerNote: 'Original note.',
            speakerNoteSource: 'Original note.',
            speakerNoteRange: {
              filePath: '/workspace/main.typ',
              start: { path: '/workspace/main.typ', line: 1, column: 14, offset: 20 },
              end: { path: '/workspace/main.typ', line: 1, column: 28, offset: 34 }
            }
          } : {})
        },
        { pageIndex: 1, logicalSlideIndex: 1, overlayIndex: 0, title: 'Two' }
      ],
      logicalSlides: [
        {
          logicalSlideIndex: 0,
          firstPageIndex: 0,
          lastPageIndex: 0,
          outlineKind: 'section' as const,
          title: 'One',
          range: sourceRange(0, 40)
        },
        {
          logicalSlideIndex: 1,
          firstPageIndex: 1,
          lastPageIndex: 1,
          outlineKind: 'slide' as const,
          title: 'Two',
          range: sourceRange(40, 80)
        }
      ],
      insertions: ['section', 'heading', 'slide'] as Array<
        'section' | 'heading' | 'slide'
      >,
      supportsSpeakerNotes: true
    },
    stage: 'ready' as const,
    issue: null,
    busy: false,
    constructors,
    ...(actions ? { actions } : {})
  }
  return (
    <>
      <SlidesSidebar model={model} />
      <PreviewPane
        svgPages={workspacePages}
        slidesModeController={controller}
        slidesWorkspace={model}
        slidesModeEnabled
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

function createSlidesActions(
  overrides: Partial<SlidesWorkspaceActions> = {}
): SlidesWorkspaceActions {
  return {
    discoverConstructors: vi.fn(),
    insert: vi.fn(),
    insertConstructor: vi.fn(),
    duplicate: vi.fn(),
    delete: vi.fn(),
    move: vi.fn(),
    setSpeakerNote: vi.fn(async () => false),
    ...overrides
  }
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

async function renderHarness(feedbackPageIndex: number | null): Promise<void> {
  if (!container) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  }
  await act(async () => {
    root?.render(<Harness feedbackPageIndex={feedbackPageIndex} />)
  })
}

function Harness({
  feedbackPageIndex,
  onEnterPresenter,
  onExit
}: {
  feedbackPageIndex: number | null
  onEnterPresenter?: (pageOrdinal: number) => void
  onExit?: () => void
}) {
  const controller = useSlidesModeController({
    enabled: true,
    pages,
    feedbackPageIndex
  })
  return (
    <div>
      <button data-testid="outside-control" type="button">Outside</button>
      <output data-testid="current-page">{controller.currentPage?.pageIndex}</output>
      <SlidesModeControls
        controller={controller}
        presenterAvailable={Boolean(onEnterPresenter)}
        onEnterPresenter={onEnterPresenter}
        onExit={onExit}
      />
    </div>
  )
}

async function pressKey(
  target: Element,
  key: string,
  repeat = false,
  options: KeyboardEventInit = {}
): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key,
      repeat,
      ...options
    }))
  })
}

async function changeTextarea(editor: HTMLTextAreaElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
      ?.set?.call(editor, value)
    editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
}

function currentPage(): string | null {
  return container!.querySelector('[data-testid="current-page"]')?.textContent ?? null
}
