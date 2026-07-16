// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { useDocumentPageInteractions } from '../../../src/renderer/src/document/page-interactions'
import { PreviewPane } from '../../../src/renderer/src/document/preview-pane'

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

describe('Document preview pointer ownership', () => {
  test('opens the selection lens without routing the button pointer up back into the page', async () => {
    const onOpenSourceLens = vi.fn()
    const resolveSourceRangeForHit = vi.fn()
    const documentTargetForSourceOffset = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <SelectionLensButtonHarness
          documentIntelligence={{
            resolveSourceRangeForHit,
            documentTargetForSourceOffset
          } as unknown as TylinaApi['documentIntelligence']}
          onOpenSourceLens={onOpenSourceLens}
        />
      )
    })

    expect(container.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()
    const page = container.querySelector('.typstPage')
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
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })
})

function SelectionLensButtonHarness({
  documentIntelligence,
  onOpenSourceLens
}: {
  documentIntelligence: TylinaApi['documentIntelligence']
  onOpenSourceLens: () => void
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
      lines={state.preview.lines}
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
