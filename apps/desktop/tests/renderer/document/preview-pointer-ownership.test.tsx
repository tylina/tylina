// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { DocumentLinkTarget } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { useDocumentPageInteractions } from '../../../../../packages/editor/src/document/page-interactions'
import {
  PreviewPane,
  type PreviewPagePoint
} from '../../../../../packages/editor/src/document/preview-pane'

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

describe('Document preview pointer ownership', () => {
  test('draws source-mapped node hover boundaries without taking pointer ownership', async () => {
    const state = createSelectionState()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <PreviewPane
        svgPages={state.preview.svgPages}
        documentWhitespaceHint={null}
        whitespaceHintDisplay={null}
        selectedRenderedPositions={[]}
        selectedRenderedSelectionBoxes={[]}
        documentNodePreviewBoxes={[
          { pageIndex: 0, x: 20, y: 30, width: 40, height: 10 }
        ]}
        sourceLensDraft={null}
        canCommitSourceLensDraft={false}
        canOpenSourceLens
        sourceLensLanguageContext={null}
        isSourceLensLanguageServiceDocumentSynced={false}
        sourceEditorLanguageServiceSession={null}
        sourceEditorDiagnosticMarkers={[]}
        previewKind="typst"
        compileStatus="success"
        compileError={null}
      />
    ))

    const boundary = container.querySelector<HTMLElement>(
      '[data-testid="document-node-preview-box"]'
    )
    expect(boundary?.style.left).toBe('20%')
    expect(boundary?.style.top).toBe('20%')
    expect(boundary?.getAttribute('aria-hidden')).toBe('true')
  })

  test('draws retained selection boxes while keeping pending geometry out of chrome', async () => {
    const state = createSelectionState()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PreviewPane
          svgPages={state.preview.svgPages}
          documentWhitespaceHint={null}
          whitespaceHintDisplay={null}
          selectedRenderedPositions={[]}
          selectedRenderedSelectionBoxes={[]}
          presentedRenderedSelectionBoxes={state.selectedRenderedSelectionBoxes}
          selectionMappingPending
          sourceLensDraft={null}
          canCommitSourceLensDraft={false}
          canOpenSourceLens
          sourceLensLanguageContext={null}
          isSourceLensLanguageServiceDocumentSynced={false}
          sourceEditorLanguageServiceSession={null}
          sourceEditorDiagnosticMarkers={[]}
          previewKind="typst"
          compileStatus="success"
          compileError={null}
          contextChromeEnabled
          onOpenSourceLens={() => undefined}
          onBlockCommand={() => undefined}
          onFormatSelection={() => undefined}
          onOpenTableEditor={() => undefined}
        />
      )
    })

    expect(container.querySelector('[data-testid="source-selection-box"]')).not.toBeNull()
    const page = container.querySelector<HTMLElement>('.typstPage')
    setPageRect(page)
    await act(async () => {
      page?.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        buttons: 0,
        clientX: 30,
        clientY: 35
      }))
    })
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()
  })

  test('keeps keyboard structure context visible and expands actions only near selection', async () => {
    vi.useFakeTimers()
    const state = createSelectionState()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PreviewPane
          svgPages={state.preview.svgPages}
          documentWhitespaceHint={null}
          whitespaceHintDisplay={null}
          selectedRenderedPositions={[]}
          selectedRenderedSelectionBoxes={state.selectedRenderedSelectionBoxes}
          showSelectionSummary
          sourceLensDraft={null}
          canCommitSourceLensDraft={false}
          canOpenSourceLens
          sourceLensLanguageContext={null}
          isSourceLensLanguageServiceDocumentSynced={false}
          sourceEditorLanguageServiceSession={null}
          sourceEditorDiagnosticMarkers={[]}
          previewKind="typst"
          compileStatus="success"
          compileError={null}
          contextChromeEnabled
          selectionContext={{
            kind: 'heading',
            headingLevel: 1,
            styles: [],
            range: state.selectedSourceRange!
          }}
          onOpenSourceLens={() => undefined}
          onBlockCommand={() => undefined}
          onFormatSelection={() => undefined}
          onOpenTableEditor={() => undefined}
        />
      )
    })

    const page = container.querySelector<HTMLElement>('.typstPage')!
    setPageRect(page)
    page.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      toJSON: () => undefined
    })
    expect(container.querySelector('[data-testid="document-selection-summary"]')
      ?.getAttribute('data-context-kind')).toBe('heading')
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()

    await act(async () => {
      page.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        buttons: 0,
        clientX: 30,
        clientY: 35
      }))
    })
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()

    await act(async () => {
      page.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        buttons: 0,
        clientX: 95,
        clientY: 95
      }))
    })
    expect(container.querySelector('[data-testid="document-selection-summary"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()
    await act(async () => vi.advanceTimersByTime(500))
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()
  })

  test('keeps selection actions reachable while the pointer crosses the page-to-bubble gap', async () => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <SelectionLensButtonHarness
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn(),
            documentTargetForSourceOffset: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onOpenSourceLens={() => undefined}
        />
      )
    })

    const page = container.querySelector<HTMLElement>('.typstPage')!
    setPageRect(page)
    await movePointer(page, 30, 35)
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()

    await movePointer(page, 95, 95)
    await act(async () => vi.advanceTimersByTime(300))
    await movePointer(page, 94, 94)
    await act(async () => vi.advanceTimersByTime(300))
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()

    const bubble = container.querySelector<HTMLElement>(
      '[data-testid="document-selection-bubble"]'
    )!
    await act(async () => {
      bubble.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
      vi.advanceTimersByTime(1_000)
    })
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()

    await act(async () => {
      bubble.dispatchEvent(new PointerEvent('pointerout', {
        bubbles: true,
        relatedTarget: page
      }))
      vi.advanceTimersByTime(500)
    })
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()
  })

  test('routes Cmd/Ctrl-click to link following without starting caret interaction', async () => {
    const onPageFollowLink = vi.fn().mockResolvedValue(null)
    const resolveSourceRangeForHit = vi.fn()
    const documentTargetForHit = vi.fn()
    const documentTargetForSourceOffset = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <SelectionLensButtonHarness
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForHit,
            documentTargetForSourceOffset
          } as unknown as TylinaApi['documentIntelligence']}
          onOpenSourceLens={() => undefined}
          onPageFollowLink={onPageFollowLink}
        />
      )
    })

    const page = container.querySelector<HTMLElement>('.typstPage')
    if (page) {
      page.setPointerCapture = vi.fn()
      page.hasPointerCapture = vi.fn().mockReturnValue(true)
      page.releasePointerCapture = vi.fn()
    }
    await act(async () => {
      page?.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 30,
        clientY: 35,
        metaKey: true,
        pointerId: 9
      }))
      page?.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 30,
        clientY: 35,
        metaKey: true,
        pointerId: 9
      }))
      await Promise.resolve()
    })

    expect(onPageFollowLink).toHaveBeenCalledOnce()
    expect(resolveSourceRangeForHit).not.toHaveBeenCalled()
    expect(documentTargetForHit).not.toHaveBeenCalled()
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })

  test('opens the selection lens without routing the button pointer up back into the page', async () => {
    const onOpenSourceLens = vi.fn()
    const resolveSourceRangeForHit = vi.fn()
    const documentTargetForHit = vi.fn()
    const documentTargetForSourceOffset = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <SelectionLensButtonHarness
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForHit,
            documentTargetForSourceOffset
          } as unknown as TylinaApi['documentIntelligence']}
          onOpenSourceLens={onOpenSourceLens}
        />
      )
    })

    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()
    const page = container.querySelector<HTMLElement>('.typstPage')
    setPageRect(page)
    await act(async () => {
      page?.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        buttons: 0,
        clientX: 30,
        clientY: 35
      }))
    })

    const toolbar = container.querySelector('[data-testid="document-selection-toolbar"]')
    const button = container.querySelector('[data-testid="source-lens-button"]')
    expect(toolbar).not.toBeNull()
    expect(button).not.toBeNull()

    await act(async () => {
      button?.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 7 })
      )
      button?.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 7 })
      )
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
      await Promise.resolve()
    })

    expect(onOpenSourceLens).toHaveBeenCalledTimes(1)
    expect(resolveSourceRangeForHit).not.toHaveBeenCalled()
    expect(documentTargetForHit).not.toHaveBeenCalled()
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })

  test('hides selection chrome from drag threshold through final drag resolution', async () => {
    const pendingHit = new Promise<never>(() => undefined)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <SelectionLensButtonHarness
          documentIntelligence={{
            resolveSourceRangeForHit: vi.fn(() => pendingHit),
            documentTargetForSourceOffset: vi.fn()
          } as unknown as TylinaApi['documentIntelligence']}
          onOpenSourceLens={() => undefined}
        />
      )
    })

    const page = container.querySelector<HTMLElement>('.typstPage')!
    setPageRect(page)
    page.setPointerCapture = vi.fn()
    page.hasPointerCapture = vi.fn().mockReturnValue(true)
    page.releasePointerCapture = vi.fn()
    await act(async () => {
      page.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        buttons: 0,
        clientX: 30,
        clientY: 35,
        pointerId: 11
      }))
    })
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()

    await act(async () => {
      page.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        buttons: 1,
        clientX: 30,
        clientY: 35,
        pointerId: 11
      }))
      page.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        buttons: 1,
        clientX: 40,
        clientY: 35,
        pointerId: 11
      }))
    })
    expect(container.querySelector('[data-testid="source-selection-box"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()

    await act(async () => {
      page.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true,
        button: 0,
        buttons: 0,
        clientX: 40,
        clientY: 35,
        pointerId: 11
      }))
    })
    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()
  })
})

function SelectionLensButtonHarness({
  documentIntelligence,
  onOpenSourceLens,
  onPageFollowLink
}: {
  documentIntelligence: TylinaApi['documentIntelligence']
  onOpenSourceLens: () => void
  onPageFollowLink?: (hit: PreviewPagePoint) => Promise<DocumentLinkTarget | null>
}) {
  const editorStateRef = useRef(createSelectionState())
  const sourceLensDraftRef = useRef(null)
  const interactions = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef,
    setEditorState(update) {
      editorStateRef.current = typeof update === 'function'
        ? update(editorStateRef.current)
        : update
    },
    sourceLensDraftRef
  })
  const state = editorStateRef.current

  return (
    <PreviewPane
      svgPages={state.preview.svgPages}
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={[]}
      selectedRenderedSelectionBoxes={state.selectedRenderedSelectionBoxes}
      sourceLensDraft={null}
      canCommitSourceLensDraft={false}
      canOpenSourceLens
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="typst"
      compileStatus="success"
      compileError={null}
      onPagePoint={interactions.handlePreviewPagePoint}
      onPageFollowLink={onPageFollowLink}
      onPageDragStart={interactions.handlePreviewPageDragStart}
      onPageDragMove={interactions.handlePreviewPageDragMove}
      onPageDragEnd={interactions.handlePreviewPageDragEnd}
      contextChromeEnabled
      onOpenSourceLens={onOpenSourceLens}
      onBlockCommand={() => undefined}
      onFormatSelection={() => undefined}
      onOpenTableEditor={() => undefined}
    />
  )
}

function createSelectionState(): EditorState {
  const source = '#rect[]'
  const state = applyRenderedSvgPages(createInitialEditorState(source), [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ])
  const filePath = state.workspace.mainFilePath
  const range = {
    filePath,
    start: { path: filePath, offset: 0, line: 0, column: 0 },
    end: { path: filePath, offset: source.length, line: 0, column: source.length }
  }

  return applySelectedRenderedSelectionBoxes(
    applySelectedSourceRange(state, range),
    [{ pageIndex: 0, x: 24, y: 32, width: 32, height: 14 }]
  )
}

function setPageRect(page: HTMLElement | null): void {
  if (!page) return
  page.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 100,
    bottom: 100,
    width: 100,
    height: 100,
    toJSON: () => undefined
  })
}

async function movePointer(
  page: HTMLElement,
  clientX: number,
  clientY: number
): Promise<void> {
  await act(async () => {
    page.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      buttons: 0,
      clientX,
      clientY
    }))
  })
}
