// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  slidesConstructorDiscoveryTimeoutMs,
  slidesInspectionEditDebounceMs,
  useSlidesWorkspace
} from '../../../../../packages/editor/src/document/slides-workspace'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { createDeferred } from '../test-support/deferred'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

describe('Slides workspace orchestration', () => {
  test('keeps external Document edits under range-based scrolling while explicit filmstrip actions can reveal pages', async () => {
    const harness = createHarness({ inspectSlideDeck: vi.fn(async () => twoSlideInspection()) })
    const rendered = createTwoPageRenderedState()
    await harness.render(rendered, null, false)
    await vi.waitFor(() => expect(harness.workspaceStage()).toBe('ready'))
    await harness.render(rendered, { key: 'external-edit:1:0:1', pageIndex: 1 }, false)
    expect(harness.pageReveal()).toBe('')
    await act(async () => harness.focusSecondPageButton().click())
    await harness.render(rendered, null, false)
    expect(harness.pageReveal()).toBe('1')
  })

  test('lets external edit frames supersede an older thumbnail focus', async () => {
    const harness = createHarness({
      inspectSlideDeck: vi.fn(async () => twoSlideInspection())
    })
    const rendered = createTwoPageRenderedState()
    await harness.render(rendered)
    await vi.waitFor(() => expect(harness.workspaceStage()).toBe('ready'))

    await act(async () => harness.focusSecondPageButton().click())
    await vi.waitFor(() => expect(harness.currentPage()).toBe('1'))

    await harness.render(rendered, {
      key: 'external-edit:1:0:1',
      pageIndex: 0
    })
    await vi.waitFor(() => expect(harness.currentPage()).toBe('0'))

    await harness.render(rendered, {
      key: 'external-edit:1:1:2',
      pageIndex: 1
    })
    await vi.waitFor(() => expect(harness.currentPage()).toBe('1'))
  })

  test('starts semantic constructor discovery when deck inspection settles', async () => {
    const requestEphemeralCompletion = vi.fn(async () => ({ items: [] }))
    const discoverSlideConstructors = vi.fn(async () => [])
    const harness = createHarness({
      discoverSlideConstructors,
      inspectSlideDeck: vi.fn(async () => twoSlideInspection()),
      requestEphemeralCompletion
    })

    await harness.render(createRenderedState())

    await vi.waitFor(() => expect(requestEphemeralCompletion).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(discoverSlideConstructors).toHaveBeenCalledOnce())
    expect(discoverSlideConstructors).toHaveBeenCalledWith(expect.objectContaining({
      afterLogicalSlideIndex: 1
    }))
    expect(harness.stage()).toBe('ready')
  })

  test('shares one in-flight constructor discovery and reuses its revision cache', async () => {
    const completion = createDeferred<unknown>()
    const requestEphemeralCompletion = vi.fn(() => completion.promise)
    const discoverSlideConstructors = vi.fn(async () => [])
    const harness = createHarness({
      discoverSlideConstructors,
      requestEphemeralCompletion
    })
    await harness.render(createRenderedState())

    await act(async () => harness.discoverButton().click())
    expect(requestEphemeralCompletion).toHaveBeenCalledOnce()

    await act(async () => {
      completion.resolve({
        items: [{
          label: 'canvas-slide',
          kind: 3,
          insertTextFormat: 2,
          insertText: 'canvas-slide(${1:})'
        }]
      })
      await completion.promise
    })
    await vi.waitFor(() => expect(discoverSlideConstructors).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(harness.stage()).toBe('ready'))

    await act(async () => harness.discoverButton().click())
    expect(requestEphemeralCompletion).toHaveBeenCalledOnce()
    expect(discoverSlideConstructors).toHaveBeenCalledOnce()
  })

  test('keeps constructor discoveries for different insertion points independent', async () => {
    const firstCompletion = createDeferred<unknown>()
    const secondCompletion = createDeferred<unknown>()
    const requestEphemeralCompletion = vi.fn()
      .mockReturnValueOnce(firstCompletion.promise)
      .mockReturnValueOnce(secondCompletion.promise)
    const discoverSlideConstructors = vi.fn(async ({ afterLogicalSlideIndex }) => [{
      label: `slide-after-${afterLogicalSlideIndex}`,
      source: '#slide()',
      selectionStartOffset: '#slide('.length,
      selectionEndOffset: '#slide('.length
    }])
    const harness = createHarness({
      discoverSlideConstructors,
      requestEphemeralCompletion
    })
    await harness.render(createRenderedState())
    await vi.waitFor(() => expect(requestEphemeralCompletion).toHaveBeenCalledOnce())

    await act(async () => harness.discoverAfterButton().click())
    expect(requestEphemeralCompletion).toHaveBeenCalledTimes(2)

    await act(async () => {
      secondCompletion.resolve({ items: [] })
      await secondCompletion.promise
    })
    await vi.waitFor(() => expect(harness.stage()).toBe('ready'))
    expect(harness.constructorAfter()).toBe('1')
    expect(harness.constructorLabels()).toBe('slide-after-1')

    await act(async () => {
      firstCompletion.resolve({ items: [] })
      await firstCompletion.promise
    })
    await vi.waitFor(() => expect(discoverSlideConstructors).toHaveBeenCalledTimes(2))
    expect(harness.constructorAfter()).toBe('1')
    expect(harness.constructorLabels()).toBe('slide-after-1')

    await act(async () => harness.discoverButton().click())
    expect(requestEphemeralCompletion).toHaveBeenCalledTimes(2)
    expect(harness.constructorAfter()).toBe('0')
    expect(harness.constructorLabels()).toBe('slide-after-0')
  })

  test('times out constructor discovery and ignores its late result', async () => {
    vi.useFakeTimers()
    const completion = createDeferred<unknown>()
    const requestEphemeralCompletion = vi.fn(() => completion.promise)
    const discoverSlideConstructors = vi.fn(async () => [{
      label: 'late-slide',
      source: '#late-slide()',
      selectionStartOffset: '#late-slide('.length,
      selectionEndOffset: '#late-slide('.length
    }])
    const harness = createHarness({
      discoverSlideConstructors,
      requestEphemeralCompletion
    })
    await harness.render(createRenderedState())
    await flushScheduledWork(0)
    expect(harness.stage()).toBe('loading')

    await flushScheduledWork(slidesConstructorDiscoveryTimeoutMs)
    expect(harness.stage()).toBe('error')

    await act(async () => {
      completion.resolve({ items: [] })
      await completion.promise
      await Promise.resolve()
    })
    expect(discoverSlideConstructors).not.toHaveBeenCalled()
    expect(harness.stage()).toBe('error')
    expect(harness.constructorLabels()).toBe('')
  })

  test('does not reinspect the deck for unrelated editor-state changes', async () => {
    const inspectSlideDeck = vi.fn(async () => slideInspection())
    const harness = createHarness({ inspectSlideDeck })
    const state = createRenderedState()
    await harness.render(state)
    await vi.waitFor(() => expect(inspectSlideDeck).toHaveBeenCalledOnce())

    await harness.render({ ...state, documentSelectionAnchorOffset: 4 })
    await Promise.resolve()

    expect(inspectSlideDeck).toHaveBeenCalledOnce()
  })

  test('coalesces successful edit revisions before reinspecting the deck', async () => {
    vi.useFakeTimers()
    const inspectSlideDeck = vi.fn(async () => slideInspection())
    const harness = createHarness({ inspectSlideDeck })
    let state = createRenderedState()
    await harness.render(state)
    await flushScheduledWork(0)
    expect(inspectSlideDeck).toHaveBeenCalledOnce()

    for (let revision = 2; revision <= 5; revision += 1) {
      state = createSuccessfulEditState(state, revision)
      await harness.render(state)
      await flushScheduledWork(slidesInspectionEditDebounceMs - 1)
    }
    expect(inspectSlideDeck).toHaveBeenCalledOnce()

    await flushScheduledWork(1)
    expect(inspectSlideDeck).toHaveBeenCalledTimes(2)
  })

  test('preanalyzes constructors once per Slides Mode document identity', async () => {
    vi.useFakeTimers()
    const inspectSlideDeck = vi.fn(async () => slideInspection())
    const requestEphemeralCompletion = vi.fn(async () => ({ items: [] }))
    const discoverSlideConstructors = vi.fn(async () => [])
    const harness = createHarness({
      discoverSlideConstructors,
      inspectSlideDeck,
      requestEphemeralCompletion
    })
    const rendered = createRenderedState()
    await harness.render(rendered)
    await flushScheduledWork(0)
    expect(requestEphemeralCompletion).toHaveBeenCalledOnce()
    expect(discoverSlideConstructors).toHaveBeenCalledOnce()

    await harness.render(createSuccessfulEditState(rendered, 2))
    await flushScheduledWork(slidesInspectionEditDebounceMs)
    expect(inspectSlideDeck).toHaveBeenCalledTimes(2)
    expect(requestEphemeralCompletion).toHaveBeenCalledOnce()
    expect(discoverSlideConstructors).toHaveBeenCalledOnce()
  })

  test('keeps canonical slide ownership ready under a successful anchor preview', async () => {
    vi.useFakeTimers()
    const inspectSlideDeck = vi.fn(async () => slideInspection())
    const harness = createHarness({ inspectSlideDeck })
    const rendered = createRenderedState()
    await harness.render(rendered)
    await flushScheduledWork(0)
    expect(harness.workspaceStage()).toBe('ready')

    const canonical = rendered
    const selectedSourceRange = slideInspection().logicalSlides[0].range
    const projected: EditorState = {
      ...canonical,
      documentAnchor: {
        kind: 'document-anchor-preview',
        selectedSourceRange,
        anchorSource: canonical.workspace.files[canonical.workspace.mainFilePath]!.contents
      },
      preview: {
        ...canonical.preview,
        snapshot: {
          ...canonical.preview.snapshot,
          sourceRevision: canonical.workspace.sourceRevision + 1
        }
      }
    }
    await harness.render(projected)
    await flushScheduledWork(slidesInspectionEditDebounceMs)

    expect(inspectSlideDeck).toHaveBeenCalledOnce()
    expect(harness.workspaceStage()).toBe('ready')
    await act(async () => harness.copyButton().click())
    expect(harness.copyButton().dataset.source).toBe('= Section\n== Slide')
  })

  test('copies only the provider-owned source from the matching successful revision', async () => {
    const harness = createHarness({})
    const rendered = createRenderedState()
    await harness.render(rendered)
    await vi.waitFor(() => expect(harness.workspaceStage()).toBe('ready'))

    await act(async () => harness.copyButton().click())
    expect(harness.copyButton().dataset.source).toBe('= Section\n== Slide')

    await harness.render({
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: rendered.workspace.sourceRevision + 1
      }
    })
    await act(async () => harness.copyButton().click())
    expect(harness.copyButton().dataset.source).toBe('')
  })

  test('applies an animation action only after the compiled deck gains one subslide', async () => {
    const applySourceCommandPlanAtCapturedRange = vi.fn(() => ({ status: 'applied' }))
    const prepareSlideEdit = vi.fn(async () => ({
      edits: [{
        startOffset: 19,
        endOffset: 19,
        replacement: '\n#pause\n\nWrite here'
      }],
      selectionStartOffset: 28,
      selectionEndOffset: 38
    }))
    const inspectSlideDeck = vi.fn(async ({ workspace }) => {
      const source = workspace.files['/untitled/main.typ']?.contents ?? ''
      return source.includes('#pause') ? slideInspection(2) : slideInspection()
    })
    const harness = createHarness({
      applySourceCommandPlanAtCapturedRange,
      inspectSlideDeck,
      prepareSlideEdit
    })
    await harness.render(createRenderedState())
    await vi.waitFor(() => expect(harness.workspaceStage()).toBe('ready'))

    await act(async () => harness.addSubslideButton().click())

    expect(prepareSlideEdit).toHaveBeenCalledWith(expect.objectContaining({
      action: { kind: 'insertSubslide', logicalSlideIndex: 0 }
    }))
    expect(inspectSlideDeck).toHaveBeenCalledTimes(2)
    expect(applySourceCommandPlanAtCapturedRange).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAnchorPageCount: 2 })
    )
  })

  test('keeps structural focus when a page-count guard clears its temporary caret', async () => {
    const rendered = createTwoPageRenderedState()
    const nextRevision = rendered.workspace.sourceRevision + 1
    const prepareSlideEdit = vi.fn(async () => ({
      edits: [{ startOffset: 0, endOffset: 0, replacement: 'Moved' }],
      selectionStartOffset: 0,
      selectionEndOffset: 5
    }))
    const inspectSlideDeck = vi.fn(async ({ workspace }) => {
      const source = workspace.files['/untitled/main.typ']?.contents ?? ''
      return source.startsWith('Moved')
        ? reorderedTwoSlideInspection()
        : twoSlideInspection()
    })
    const applySourceCommandPlanAtCapturedRange = vi.fn(() => ({
      status: 'applied',
      snapshot: { revision: nextRevision, sourceRevision: nextRevision }
    }))
    const harness = createHarness({
      applySourceCommandPlanAtCapturedRange,
      inspectSlideDeck,
      prepareSlideEdit
    })
    await harness.render(rendered)
    await vi.waitFor(() => expect(harness.workspaceStage()).toBe('ready'))

    await act(async () => harness.moveButton().click())
    expect(inspectSlideDeck).toHaveBeenCalledTimes(2)
    expect(applySourceCommandPlanAtCapturedRange).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAnchorPageCount: 2 })
    )

    const filePath = rendered.workspace.mainFilePath
    const movedCanonical = applyRenderedSvgPages({
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: nextRevision,
        files: {
          ...rendered.workspace.files,
          [filePath]: {
            ...rendered.workspace.files[filePath]!,
            contents: `Moved${rendered.workspace.files[filePath]!.contents}`
          }
        }
      },
      selectedSourceRange: {
        filePath,
        start: { path: filePath, line: 0, column: 0, offset: 0 },
        end: { path: filePath, line: 0, column: 5, offset: 5 }
      }
    }, rendered.preview.svgPages)
    const moved: EditorState = {
      ...movedCanonical,
      selectedSourceRange: null
    }
    await harness.render(moved)

    await vi.waitFor(() => expect(harness.currentPage()).toBe('1'))
  })

  test('focuses a newly inserted page after its compiled inspection arrives', async () => {
    const rendered = createRenderedState()
    const nextRevision = rendered.workspace.sourceRevision + 1
    const replacement = '\n== New slide\n'
    const insertOffset = rendered.workspace.files[rendered.workspace.mainFilePath]!
      .contents.length
    const prepareSlideEdit = vi.fn(async () => ({
      edits: [{ startOffset: insertOffset, endOffset: insertOffset, replacement }],
      selectionStartOffset: insertOffset + replacement.length,
      selectionEndOffset: insertOffset + replacement.length
    }))
    const inspectSlideDeck = vi.fn(async ({ workspace }) => {
      const source = workspace.files['/untitled/main.typ']?.contents ?? ''
      return source.includes('New slide') ? twoSlideInspection() : slideInspection()
    })
    const applySourceCommandPlanAtCapturedRange = vi.fn(() => ({
      status: 'applied',
      snapshot: { revision: nextRevision, sourceRevision: nextRevision }
    }))
    const harness = createHarness({
      applySourceCommandPlanAtCapturedRange,
      inspectSlideDeck,
      prepareSlideEdit
    })
    await harness.render(rendered)
    await vi.waitFor(() => expect(harness.workspaceStage()).toBe('ready'))

    await act(async () => harness.insertButton().click())
    expect(inspectSlideDeck).toHaveBeenCalledTimes(2)
    expect(applySourceCommandPlanAtCapturedRange).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAnchorPageCount: 2 })
    )

    const filePath = rendered.workspace.mainFilePath
    const source = `${rendered.workspace.files[filePath]!.contents}${replacement}`
    const insertedCanonical = applyRenderedSvgPages({
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: nextRevision,
        files: {
          ...rendered.workspace.files,
          [filePath]: { ...rendered.workspace.files[filePath]!, contents: source }
        }
      },
      selectedSourceRange: {
        filePath,
        start: {
          path: filePath,
          line: 3,
          column: 0,
          offset: insertOffset + replacement.length
        },
        end: {
          path: filePath,
          line: 3,
          column: 0,
          offset: insertOffset + replacement.length
        }
      }
    }, createTwoPageRenderedState().preview.svgPages)
    const inserted: EditorState = {
      ...insertedCanonical,
      documentAnchor: {
        kind: 'document-anchor-preview',
        selectedSourceRange: insertedCanonical.selectedSourceRange!,
        anchorSource: insertedCanonical.workspace.files[filePath]!.contents,
        expectedPageCount: 2
      },
      preview: {
        ...insertedCanonical.preview,
        snapshot: {
          ...insertedCanonical.preview.snapshot,
          sourceRevision: nextRevision + 1
        }
      }
    }
    await harness.render(inserted)

    await vi.waitFor(() => expect(harness.currentPage()).toBe('1'))
  })
})

function createHarness({
  applySourceCommandPlanAtCapturedRange = vi.fn(() => ({ status: 'applied' })),
  discoverSlideConstructors = vi.fn(async () => []),
  inspectSlideDeck = vi.fn(async () => slideInspection()),
  prepareSlideEdit = vi.fn(async () => null),
  requestEphemeralCompletion = vi.fn(async () => ({ items: [] }))
}: {
  applySourceCommandPlanAtCapturedRange?: ReturnType<typeof vi.fn>
  discoverSlideConstructors?: ReturnType<typeof vi.fn>
  inspectSlideDeck?: ReturnType<typeof vi.fn>
  prepareSlideEdit?: ReturnType<typeof vi.fn>
  requestEphemeralCompletion?: ReturnType<typeof vi.fn>
}) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const documentIntelligence = {
    discoverSlideConstructors,
    inspectSlideDeck,
    prepareSlideEdit,
    renderPngOverview: vi.fn(),
    validateWorkspace: vi.fn(async () => ({ valid: true, diagnostics: [] }))
  } as NonNullable<Parameters<typeof useSlidesWorkspace>[0]['documentIntelligence']>
  const languageServiceSession = {
    requestEphemeralCompletion
  } as unknown as SourceEditorLanguageServiceSession
  const sourceCommands = { applySourceCommandPlanAtCapturedRange } as unknown as NonNullable<
    Parameters<typeof useSlidesWorkspace>[0]['sourceCommands']
  >

  return {
    async render(
      state: EditorState,
      externalEditPageFocus: { key: string; pageIndex: number } | null = null,
      navigationEnabled = true
    ): Promise<void> {
      await act(async () => {
        root?.render(
          <Harness
            documentIntelligence={documentIntelligence}
            externalEditPageFocus={externalEditPageFocus}
            navigationEnabled={navigationEnabled}
            languageServiceSession={languageServiceSession}
            sourceCommands={sourceCommands}
            state={state}
          />
        )
      })
    },
    discoverButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="discover"]')!
    },
    discoverAfterButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="discover-after"]')!
    },
    copyButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="copy-source"]')!
    },
    addSubslideButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="add-subslide"]')!
    },
    insertButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="insert-slide"]')!
    },
    moveButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="move-slide"]')!
    },
    focusSecondPageButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="focus-second-page"]')!
    },
    currentPage(): string | null {
      return container!.querySelector('[data-testid="current-page"]')?.textContent ?? null
    },
    pageReveal(): string | null {
      return container!.querySelector('[data-testid="page-reveal"]')?.textContent ?? null
    },
    workspaceStage(): string | null {
      return container!.querySelector('[data-testid="workspace-stage"]')?.textContent ?? null
    },
    stage(): string | null {
      return container!.querySelector('[data-testid="constructor-stage"]')?.textContent ?? null
    },
    constructorAfter(): string | null {
      return container!.querySelector('[data-testid="constructor-after"]')?.textContent ?? null
    },
    constructorLabels(): string | null {
      return container!.querySelector('[data-testid="constructor-labels"]')?.textContent ?? null
    }
  }
}

function Harness({
  documentIntelligence,
  externalEditPageFocus,
  navigationEnabled,
  languageServiceSession,
  sourceCommands,
  state
}: {
  documentIntelligence: NonNullable<
    Parameters<typeof useSlidesWorkspace>[0]['documentIntelligence']
  >
  externalEditPageFocus: { key: string; pageIndex: number } | null
  navigationEnabled: boolean
  languageServiceSession: SourceEditorLanguageServiceSession
  sourceCommands: NonNullable<Parameters<typeof useSlidesWorkspace>[0]['sourceCommands']>
  state: EditorState
}) {
  const model = useSlidesWorkspace({
    enabled: true,
    navigationEnabled,
    documentIntelligence,
    externalEditPageFocus,
    feedbackPageIndex: null,
    languageServiceSession,
    sourceCommands,
    state
  })
  return (
    <>
      <button
        data-testid="discover"
        disabled={!model.actions}
        onClick={() => {
          model.actions?.discoverConstructors(0)
          model.actions?.discoverConstructors(0)
        }}
        type="button"
      >
        Discover
      </button>
      <button
        data-testid="discover-after"
        disabled={!model.actions}
        onClick={() => model.actions?.discoverConstructors(1)}
        type="button"
      >
        Discover after
      </button>
      <output data-testid="constructor-stage">{model.constructors.stage}</output>
      <output data-testid="constructor-after">
        {model.constructors.afterLogicalSlideIndex}
      </output>
      <output data-testid="constructor-labels">
        {model.constructors.items.map((item) => item.label).join(',')}
      </output>
      <output data-testid="workspace-stage">{model.stage}</output>
      <output data-testid="current-page">{model.navigation.currentPage?.pageIndex}</output>
      <output data-testid="page-reveal">{model.navigation.pageRevealRequest?.pageIndex}</output>
      <button
        data-testid="copy-source"
        onClick={(event) => {
          event.currentTarget.dataset.source = model.actions?.copySource(0) ?? ''
        }}
        type="button"
      >
        Copy source
      </button>
      <button
        data-testid="add-subslide"
        onClick={() => model.actions?.addSubslide(0)}
        type="button"
      >
        Add animation step
      </button>
      <button
        data-testid="insert-slide"
        onClick={() => model.actions?.insert('slide', 0)}
        type="button"
      >
        Insert slide
      </button>
      <button
        data-testid="move-slide"
        onClick={() => model.actions?.move(0, 1, 'after')}
        type="button"
      >
        Move slide
      </button>
      <button
        data-testid="focus-second-page"
        onClick={() => model.focusSourceEntry?.(
          1,
          twoSlideInspection().logicalSlides[1]!.range
        )}
        type="button"
      >
        Focus second page
      </button>
    </>
  )
}

function createRenderedState(): EditorState {
  return applyRenderedSvgPages(createInitialEditorState('= Section\n== Slide\n'), [{
    pageIndex: 0,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: 0 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" />'
  }])
}

function createTwoPageRenderedState(): EditorState {
  return applyRenderedSvgPages(createInitialEditorState('= Section\n== Slide\n'), [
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
  ])
}

function createSuccessfulEditState(state: EditorState, sourceRevision: number): EditorState {
  const filePath = state.workspace.mainFilePath
  const sourceFile = state.workspace.files[filePath]!
  return applyRenderedSvgPages({
    ...state,
    workspace: {
      ...state.workspace,
      sourceRevision,
      files: {
        ...state.workspace.files,
        [filePath]: {
          ...sourceFile,
          contents: `${sourceFile.contents}\nEdit ${sourceRevision}`
        }
      }
    }
  }, state.preview.svgPages)
}

async function flushScheduledWork(durationMs: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(durationMs)
    await Promise.resolve()
    await Promise.resolve()
  })
}

function slideInspection(subslideCount = 1) {
  const pages = Array.from({ length: subslideCount }, (_, pageIndex) => ({
    pageIndex,
    logicalSlideIndex: 0,
    overlayIndex: pageIndex,
    title: 'Slide'
  }))
  return {
    kind: 'touying' as const,
    pages,
    logicalSlides: [{
      logicalSlideIndex: 0,
      firstPageIndex: 0,
      lastPageIndex: pages.length - 1,
      subslideCount,
      canAddSubslide: true,
      outlineKind: 'slide' as const,
      title: 'Slide',
      range: {
        filePath: '/untitled/main.typ',
        start: { path: '/untitled/main.typ', line: 0, column: 0, offset: 0 },
        end: { path: '/untitled/main.typ', line: 1, column: 8, offset: 18 }
      }
    }],
    insertions: ['section', 'subsection', 'dividedSlide', 'slide'] as const,
    supportsSpeakerNotes: true
  }
}

function twoSlideInspection() {
  const first = slideInspection()
  return {
    ...first,
    pages: [
      ...first.pages,
      { pageIndex: 1, logicalSlideIndex: 1, overlayIndex: 0, title: 'Second slide' }
    ],
    logicalSlides: [
      ...first.logicalSlides,
      {
        ...first.logicalSlides[0],
        logicalSlideIndex: 1,
        firstPageIndex: 1,
        lastPageIndex: 1,
        title: 'Second slide'
      }
    ]
  }
}

function reorderedTwoSlideInspection() {
  const inspection = twoSlideInspection()
  return {
    ...inspection,
    pages: [
      { pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0, title: 'Second slide' },
      { pageIndex: 1, logicalSlideIndex: 1, overlayIndex: 0, title: 'Slide' }
    ],
    logicalSlides: [
      { ...inspection.logicalSlides[1], logicalSlideIndex: 0, firstPageIndex: 0,
        lastPageIndex: 0 },
      { ...inspection.logicalSlides[0], logicalSlideIndex: 1, firstPageIndex: 1,
        lastPageIndex: 1 }
    ]
  }
}
