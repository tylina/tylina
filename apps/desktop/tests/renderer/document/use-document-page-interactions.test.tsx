// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import {
  useDocumentPageInteractions,
  type DocumentPageInteractions
} from '../../../src/renderer/src/document/page-interactions'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

describe('Document page interactions', () => {
  test('resolves a click against the current render generation instead of a stale render closure', async () => {
    const firstRender = renderState(createInitialEditorState('alpha'))
    const currentRender = renderState(firstRender)
    const resolvedRange = {
      filePath: currentRender.workspace.mainFilePath,
      start: {
        path: currentRender.workspace.mainFilePath,
        offset: 0,
        line: 0,
        column: 0
      },
      end: {
        path: currentRender.workspace.mainFilePath,
        offset: 0,
        line: 0,
        column: 0
      }
    }
    const resolveSourceRangeForHit = vi.fn().mockResolvedValue(resolvedRange)
    const stateRef = { current: firstRender }
    let controller: DocumentPageInteractions | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <PageInteractionHarness
          stateRef={stateRef}
          documentIntelligence={{
            resolveSourceRangeForHit
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    stateRef.current = currentRender
    await act(async () => {
      controller?.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 }
      })
      await Promise.resolve()
    })

    expect(resolveSourceRangeForHit).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace: expect.objectContaining({
          renderGeneration: currentRender.workspace.renderGeneration
        })
      })
    )
    expect(stateRef.current.selectedSourceRange).toEqual(resolvedRange)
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
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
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
