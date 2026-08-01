// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  SlidesModeControls,
  useSlidesModeController
} from '../../../src/renderer/src/document/slides-mode'
import { PreviewPane } from '../../../src/renderer/src/document/preview-pane'
import { SlidesSidebar } from '../../../src/renderer/src/document/slides-sidebar'
import type { SlidesWorkspaceActions } from '../../../src/renderer/src/document/slides-workspace'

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

  test('offers slide-level actions from the thumbnail context menu', async () => {
    const duplicate = vi.fn()
    const move = vi.fn()
    const actions: SlidesWorkspaceActions = {
      insert: vi.fn(),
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
    await act(async () => duplicateButton?.click())
    expect(duplicate).toHaveBeenCalledWith(0)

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
    await act(async () => moveLaterButton?.click())
    expect(move).toHaveBeenCalledWith(0, 1, 'after')
  })

  test('uses the thumbnail midpoint as the semantic drag reorder boundary', async () => {
    const move = vi.fn()
    const actions: SlidesWorkspaceActions = {
      insert: vi.fn(),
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
      insert: vi.fn(),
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
  withNote = false
}: {
  actions?: SlidesWorkspaceActions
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
          title: 'One',
          range: sourceRange(0, 40)
        },
        {
          logicalSlideIndex: 1,
          firstPageIndex: 1,
          lastPageIndex: 1,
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

async function pressKey(target: Element, key: string, repeat = false): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key, repeat }))
  })
}

function currentPage(): string | null {
  return container!.querySelector('[data-testid="current-page"]')?.textContent ?? null
}
