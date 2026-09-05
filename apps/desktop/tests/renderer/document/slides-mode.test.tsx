// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SlideConstructorInsertion } from '@tylina/document-intelligence'

import { useSlidesModeController } from '../../../../../packages/editor/src/document/slides-mode'
import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'
import { SlidesSidebar } from '../../../../../packages/editor/src/document/slides-sidebar'
import type { SlidesWorkspaceActions } from '../../../../../packages/editor/src/document/slides-workspace'
import { createDeferred } from '../test-support/deferred'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  Reflect.deleteProperty(document, 'execCommand')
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

  test('uses a vertical wheel gesture on the document stage to advance one slide', async () => {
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
              pageOffset: { x: 0, y: 0 },
              svg: ''
            },
            {
              pageIndex: 1,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 0, y: 95 },
              svg: ''
            },
            {
              pageIndex: 2,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 0, y: 190 },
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
        />
      )
    })

    const surface = container.querySelector<HTMLElement>('[data-testid="document-preview"]')!
    const firstWheel = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: 60
    })
    await act(async () => surface.dispatchEvent(firstWheel))
    expect(firstWheel.defaultPrevented).toBe(true)
    expect(surface.getAttribute('data-slides-page-index')).toBe('1')

    await act(async () => {
      surface.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 120
      }))
    })
    expect(surface.getAttribute('data-slides-page-index')).toBe('1')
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
    expect(thumbnails[0].getAttribute('data-active')).toBe('false')
    expect(thumbnails[1].getAttribute('data-active')).toBe('true')
    expect(thumbnails[1].getAttribute('aria-current')).toBe('page')

    await act(async () => {
      thumbnails[1].dispatchEvent(new KeyboardEvent('keydown', {
        altKey: true,
        bubbles: true,
        key: 'ArrowUp'
      }))
    })
    expect(move).toHaveBeenCalledWith(1, 0, 'before', 1)

    await pressKey(thumbnails[1], 'd', false, { metaKey: true })
    expect(duplicate).toHaveBeenCalledWith(1, 1)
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

  test('uses an independent raster image for each physical page', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} />)
    })

    const firstImage = container.querySelector<HTMLImageElement>(
      '.slidesSidebarThumbnail[data-active="true"] .slidesSidebarPageFrame img'
    )!
    expect(firstImage).not.toBeNull()
    const firstSource = firstImage.src

    const thumbnails = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )
    await act(async () => thumbnails[1].click())
    const secondImage = thumbnails[1].querySelector<HTMLImageElement>(
      '.slidesSidebarPageFrame img'
    )!
    expect(secondImage).not.toBeNull()
    expect(secondImage.src).not.toBe(firstSource)
    expect(secondImage.getAttribute('style')).toBeNull()
  })

  test('appends bottom-menu constructors after the final logical slide', async () => {
    const constructor: SlideConstructorInsertion = {
      label: 'canvas-slide',
      source: '#canvas-slide[Write here]',
      selectionStartOffset: '#canvas-slide['.length,
      selectionEndOffset: '#canvas-slide[Write here'.length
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
          constructors={{
            stage: 'ready',
            items: [constructor],
            afterLogicalSlideIndex: 1
          }}
        />
      )
    })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.slidesSidebarAdd')?.click()
    })
    expect(discoverConstructors).toHaveBeenCalledWith(1)
    expect(document.querySelector('.slidesSidebarInsertMenu')).not.toBeNull()
    const customButton = Array.from(document.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarInsertMenu button'
    )).find((button) => button.textContent === 'canvas-slide')
    expect(customButton?.dataset.slideConstructor).toBe('canvas-slide')
    await act(async () => customButton?.click())
    expect(insertConstructor).toHaveBeenCalledWith(constructor, 1)
    expect(document.activeElement).toBe(
      container.querySelector<HTMLButtonElement>('.slidesSidebarAdd')
    )
  })

  test('updates an open insert menu only from its matching discovery', async () => {
    const first: SlideConstructorInsertion = {
      label: 'title-slide',
      source: '#title-slide()',
      selectionStartOffset: '#title-slide('.length,
      selectionEndOffset: '#title-slide('.length
    }
    const later: SlideConstructorInsertion = {
      label: 'canvas-slide',
      source: '#canvas-slide[Write here]',
      selectionStartOffset: '#canvas-slide['.length,
      selectionEndOffset: '#canvas-slide[Write here'.length
    }
    const actions = createSlidesActions()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness
        actions={actions}
        constructors={{ stage: 'loading', items: [], afterLogicalSlideIndex: 1 }}
      />)
    })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.slidesSidebarAdd')?.click()
    })
    expect(document.querySelector('.slidesSidebarInsertMenu .isLoading')).not.toBeNull()

    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness
        actions={actions}
        constructors={{ stage: 'ready', items: [later], afterLogicalSlideIndex: 0 }}
      />)
    })
    expect(document.querySelector('[data-slide-constructor="canvas-slide"]')).toBeNull()
    expect(document.querySelector('.slidesSidebarInsertMenu .isLoading')).not.toBeNull()

    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness
        actions={actions}
        constructors={{ stage: 'ready', items: [first], afterLogicalSlideIndex: 1 }}
      />)
    })
    expect(document.querySelector('[data-slide-constructor="title-slide"]')).not.toBeNull()
    expect(document.querySelector('.slidesSidebarInsertMenu .isLoading')).toBeNull()

  })

  test('keeps a menu through programmatic scroll and closes it for user wheel input', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} />)
    })

    const list = container.querySelector<HTMLDivElement>('.slidesSidebarList')!
    list.scrollTop = 120
    await act(async () => list.dispatchEvent(new Event('scroll', { bubbles: true })))
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('.slidesSidebarAdd')?.click()
    })
    expect(document.querySelector('.slidesSidebarInsertMenu')).not.toBeNull()

    await act(async () => list.dispatchEvent(new Event('scroll', { bubbles: true })))
    expect(document.querySelector('.slidesSidebarInsertMenu')).not.toBeNull()

    list.scrollTop = 140
    await act(async () => list.dispatchEvent(new Event('scroll', { bubbles: true })))
    expect(document.querySelector('.slidesSidebarInsertMenu')).not.toBeNull()

    await act(async () => list.dispatchEvent(new Event('wheel', { bubbles: true })))
    expect(document.querySelector('.slidesSidebarInsertMenu')).toBeNull()
  })

  test('offers slide-level actions from the thumbnail context menu', async () => {
    const copiedFormats = new Map<string, string>()
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => {
        const event = new Event('copy', { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'clipboardData', {
          value: {
            setData: (type: string, value: string) => copiedFormats.set(type, value)
          }
        })
        document.dispatchEvent(event)
        return true
      })
    })
    const copySource = vi.fn(() => '== One\n\nBody')
    const duplicate = vi.fn()
    const addSubslide = vi.fn()
    const deleteSlide = vi.fn()
    const move = vi.fn()
    const actions: SlidesWorkspaceActions = {
      discoverConstructors: vi.fn(),
      copySource,
      insert: vi.fn(),
      insertConstructor: vi.fn(),
      addSubslide,
      duplicate,
      delete: deleteSlide,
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
    const standardActions = ['cut', 'copy', 'paste', 'select-all'].map((action) =>
      document.querySelector<HTMLButtonElement>(
        `.slidesSidebarContextMenu [data-action="${action}"]`
      )
    )
    expect(standardActions.every(Boolean)).toBe(true)
    expect(standardActions[0]?.disabled).toBe(false)
    expect(standardActions[1]?.disabled).toBe(false)
    expect(standardActions[2]?.disabled).toBe(true)
    expect(standardActions[3]?.disabled).toBe(true)
    expect(document.querySelector('[data-action="copy"]')?.textContent).toContain('Copy')
    expect(document.querySelector('[data-action="duplicate"]')?.textContent)
      .toContain('Duplicate slide')
    expect((document.querySelector('[data-action="add-subslide"]') as HTMLButtonElement).disabled)
      .toBe(true)

    await act(async () => standardActions[1]?.click())
    expect(copySource).toHaveBeenCalledWith(0)
    expect(copiedFormats.get('text/plain')).toBe('== One\n\nBody')
    expect(deleteSlide).not.toHaveBeenCalled()

    const secondThumbnail = container.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarThumbnail'
    )[1]!
    await act(async () => {
      secondThumbnail.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 60
      }))
    })
    const addSubslideButton = document.querySelector<HTMLButtonElement>(
      '[data-action="add-subslide"]'
    )!
    expect(addSubslideButton.disabled).toBe(false)
    await act(async () => addSubslideButton.click())
    expect(addSubslide).toHaveBeenCalledWith(1)

    await act(async () => {
      thumbnail.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 60
      }))
    })
    const duplicateButton = Array.from(document.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarContextMenu button'
    )).find((button) => button.textContent?.includes('Duplicate slide'))
    expect(document.activeElement).toBe(
      document.querySelector<HTMLButtonElement>('.slidesSidebarContextMenu button:not(:disabled)')
    )
    await act(async () => duplicateButton?.click())
    expect(duplicate).toHaveBeenCalledWith(0, 0)
    expect(document.activeElement).toBe(thumbnail)

    await act(async () => {
      thumbnail.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 60
      }))
    })
    const moveLaterButton = Array.from(document.querySelectorAll<HTMLButtonElement>(
      '.slidesSidebarContextMenu button'
    )).find((button) => button.textContent?.includes('Move slide later'))
    await pressKey(document.activeElement!, 'm')
    expect(document.activeElement).toBe(moveLaterButton)
    await act(async () => moveLaterButton?.click())
    expect(move).toHaveBeenCalledWith(0, 1, 'after', 0)

    thumbnail.focus()
    await pressKey(thumbnail, 'F10', false, { shiftKey: true })
    expect(document.querySelector('.slidesSidebarContextMenu')).not.toBeNull()
    await pressKey(document.activeElement!, 'Escape')
    expect(document.querySelector('.slidesSidebarContextMenu')).toBeNull()
    expect(document.activeElement).toBe(thumbnail)

    await act(async () => {
      thumbnail.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 60
      }))
    })
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-action="cut"]')?.click()
    })
    expect(deleteSlide).toHaveBeenCalledWith(0)
  })

  test('anchors the context new-slide menu beside the invoked item', async () => {
    const discoverConstructors = vi.fn()
    const insert = vi.fn()
    const actions = createSlidesActions({ discoverConstructors, insert })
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
    const newSlide = document.querySelector<HTMLButtonElement>(
      '.slidesSidebarContextMenu [data-action="insert"]'
    )!
    vi.spyOn(newSlide, 'getBoundingClientRect').mockReturnValue({
      top: 60,
      bottom: 92,
      height: 32,
      left: 40,
      right: 214,
      width: 174,
      x: 40,
      y: 60,
      toJSON: () => ({})
    })

    await act(async () => newSlide.click())

    const menu = document.querySelector<HTMLElement>('.slidesSidebarInsertMenu')!
    expect(menu).not.toBeNull()
    expect(menu.parentElement).toBe(document.body)
    expect(menu.style.position).toBe('fixed')
    expect(menu.style.left).toBe('218px')
    expect(menu.style.top).toBe('60px')
    expect(discoverConstructors).toHaveBeenCalledWith(0)

    await act(async () => {
      menu.querySelector<HTMLButtonElement>('[data-slide-insertion-kind="slide"]')?.click()
    })
    expect(insert).toHaveBeenCalledWith('slide', 0)
  })

  test('keeps the new-slide action at the scrollable end of the outline', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} />)
    })

    const list = container.querySelector('.slidesSidebarList')!
    expect(list.querySelector('.slidesSidebarAddSlot .slidesSidebarAdd')).not.toBeNull()
    expect(container.querySelector('.slidesSidebarFooter')).toBeNull()
  })

  test('uses the thumbnail midpoint as the semantic drag reorder boundary', async () => {
    const move = vi.fn()
    const actions: SlidesWorkspaceActions = {
      discoverConstructors: vi.fn(),
      copySource: vi.fn(() => '== One\n\nBody'),
      insert: vi.fn(),
      insertConstructor: vi.fn(),
      addSubslide: vi.fn(),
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
    expect(move).toHaveBeenCalledWith(0, 1, 'after', 0)
  })

  test('shows existing Touying speaker notes by default and saves an edited draft', async () => {
    const setSpeakerNote = vi.fn(async () => true)
    const actions: SlidesWorkspaceActions = {
      discoverConstructors: vi.fn(),
      copySource: vi.fn(() => '== One\n\nBody'),
      insert: vi.fn(),
      insertConstructor: vi.fn(),
      addSubslide: vi.fn(),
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
      container!.querySelector<HTMLButtonElement>(
        '[data-action="toggle-speaker-notes"]'
      )?.click()
    })
    expect(container.querySelector('[data-testid="slides-speaker-notes"]')).toBeNull()
  })

  test('hides an empty notes pane and creates it from the bottom control bar', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(<SharedSlidesWorkspaceHarness actions={createSlidesActions()} />)
    })

    expect(container.querySelector('[data-testid="slides-speaker-notes"]')).toBeNull()
    const add = container.querySelector<HTMLButtonElement>(
      '[data-testid="slides-mode-controls"] [data-action="add-speaker-note"]'
    )!
    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="slides-mode-controls"] [data-action="toggle-speaker-notes"]'
    )!
    expect(add).not.toBeNull()
    expect(toggle.getAttribute('aria-pressed')).toBe('true')

    await act(async () => add.click())

    expect(container.querySelector<HTMLTextAreaElement>(
      '[data-testid="slides-speaker-notes"] textarea'
    )).not.toBeNull()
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
    const add = container.querySelector<HTMLButtonElement>(
      '[data-action="add-speaker-note"]'
    )!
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
    svg: ''
  },
  {
    pageIndex: 1,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: 95 },
    svg: ''
  }
]

function SharedSlidesWorkspaceHarness({
  actions,
  constructors = { stage: 'idle', items: [], afterLogicalSlideIndex: undefined },
  withNote = false
}: {
  actions?: SlidesWorkspaceActions
  constructors?: {
    stage: 'idle' | 'loading' | 'ready' | 'error'
    items: SlideConstructorInsertion[]
    afterLogicalSlideIndex: number | null | undefined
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
          subslideCount: 1,
          canAddSubslide: false,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: false,
          canMoveLater: true,
          outlineKind: 'section' as const,
          title: 'One',
          range: sourceRange(0, 40)
        },
        {
          logicalSlideIndex: 1,
          firstPageIndex: 1,
          lastPageIndex: 1,
          subslideCount: 1,
          canAddSubslide: true,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: true,
          canMoveLater: false,
          outlineKind: 'slide' as const,
          title: 'Two',
          range: sourceRange(40, 80)
        }
      ],
      insertions: ['section', 'subsection', 'dividedSlide', 'slide'] as Array<
        'section' | 'subsection' | 'dividedSlide' | 'slide'
      >,
      supportsSpeakerNotes: true
    },
    stage: 'ready' as const,
    issue: null,
    busy: false,
    constructors,
    thumbnails: {
      lastError: null,
      pages: new Map(workspacePages.map((page) => [page.pageIndex, {
        pageIndex: page.pageIndex,
        pageSize: page.pageSize,
        pixelWidth: 160,
        pixelHeight: 90,
        renderGeneration: 1,
        sourceRevision: 0,
        png: new Blob([`thumbnail-${page.pageIndex}`], { type: 'image/png' })
      }])),
      rendererAttached: true,
      setDemand: vi.fn(),
      attachRenderer: vi.fn()
    },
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
    copySource: vi.fn(() => '== Slide\n\nBody'),
    insert: vi.fn(),
    insertConstructor: vi.fn(),
    addSubslide: vi.fn(),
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
