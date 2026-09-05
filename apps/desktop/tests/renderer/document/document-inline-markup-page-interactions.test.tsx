// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentInlineMarkupTargetProjection,
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  useDocumentPageInteractions,
  type DocumentPageInteractions
} from '../../../../../packages/editor/src/document/page-interactions'

(globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT: boolean
}).IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

describe('Document inline markup page interactions', () => {
  test('maps a projected marker hit through its canonical source range', async () => {
    const source = '*strong*'
    const canonicalState = renderState(createInitialEditorState(source))
    const inlineMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: sourceRange(canonicalState, 0, source.length),
      openingMarkerRange: sourceRange(canonicalState, 0, 1),
      contentRange: sourceRange(canonicalState, 1, source.length - 1),
      closingMarkerRange: sourceRange(
        canonicalState,
        source.length - 1,
        source.length
      )
    }
    const target = {
      kind: 'text' as const,
      range: sourceRange(canonicalState, 1, 1),
      inlineMarkups: [inlineMarkup]
    }
    const projectedState = applyRenderedSvgPages(
      applyDocumentInlineMarkupTargetProjection(canonicalState, target),
      canonicalState.preview.svgPages
    )
    const documentTargetForHit = vi.fn().mockResolvedValue({
      hitRange: sourceRange(projectedState, 0, 2),
      target: {
        kind: 'text',
        range: sourceRange(projectedState, 2, 2)
      }
    })
    const stateRef = { current: projectedState }
    let controller: DocumentPageInteractions | null = null
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            documentTargetForHit
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })
    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(documentTargetForHit).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace: expect.objectContaining({
          files: expect.objectContaining({
            [projectedState.workspace.mainFilePath]: expect.objectContaining({
              contents: '\\**strong*\\*'
            })
          })
        })
      })
    )
    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRange(canonicalState, 1, 1)
    )
  })
})

function PageInteractionHarness({
  stateRef,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPageInteractions): void
}): null {
  const sourceLensDraftRef = useRef(null)
  const controller = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function'
        ? update(stateRef.current)
        : update
    },
    sourceLensDraftRef
  })
  onController(controller)
  return null
}

function renderState(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ])
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
