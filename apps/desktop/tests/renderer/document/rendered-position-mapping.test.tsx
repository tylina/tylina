// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyDocumentPointTargetResolution,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import {
  useDocumentRenderedFeedbackMapping,
  type DocumentRenderedPositionPreference
} from '../../../src/renderer/src/document/use-rendered-source-feedback'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

describe('Document rendered position mapping', () => {
  test('remaps the same source caret when another rendered occurrence is clicked', async () => {
    const rendered = renderState(createInitialEditorState('= Heading'))
    const range = createSourceRangeForSelection({
      source: '= Heading',
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 3, end: 3 }
    })!
    const outlinePosition = {
      pageIndex: 0,
      x: 30,
      y: 70,
      height: 12,
      kind: 'text' as const
    }
    const bodyPosition = {
      pageIndex: 2,
      x: 80,
      y: 110,
      height: 18,
      kind: 'text' as const
    }
    const initialState = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, range),
      [outlinePosition, bodyPosition]
    )
    const renderedPositionsForSourceOffset = vi.fn().mockResolvedValue([
      outlinePosition,
      bodyPosition
    ])
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({ kind: 'text', range }),
      renderedPositionsForSourceOffset,
      renderedSelectionBoxesForSourceRange: vi.fn()
    } as unknown as TylinaApi['documentIntelligence']
    const controlRef: { current: MappingHarnessControl | null } = { current: null }
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <MappingHarness
          controlRef={controlRef}
          documentIntelligence={documentIntelligence}
          initialState={initialState}
          range={range}
        />
      )
      await Promise.resolve()
    })
    expect(renderedPositionsForSourceOffset).not.toHaveBeenCalled()

    await act(async () => {
      controlRef.current?.clickOccurrence({
        filePath: range.filePath,
        offset: range.start.offset,
        pageIndex: 2,
        pagePoint: { x: 82, y: 120 },
        renderGeneration: rendered.workspace.renderGeneration,
        sourceRevision: rendered.workspace.sourceRevision
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(renderedPositionsForSourceOffset).toHaveBeenCalledOnce()
    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([
      bodyPosition,
      outlinePosition
    ])
  })
})

interface MappingHarnessControl {
  state: EditorState
  clickOccurrence(preference: DocumentRenderedPositionPreference): void
}

function MappingHarness({
  initialState,
  documentIntelligence,
  range,
  controlRef
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  range: NonNullable<EditorState['selectedSourceRange']>
  controlRef: { current: MappingHarnessControl | null }
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  const renderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  stateRef.current = state
  controlRef.current = {
    state,
    clickOccurrence(preference) {
      renderedPositionPreferenceRef.current = preference
      setState((currentState) => applyDocumentPointTargetResolution(
        currentState,
        range,
        { kind: 'text', range }
      ))
    }
  }

  useDocumentRenderedFeedbackMapping({
    documentIntelligence,
    editorState: state,
    editorStateRef: stateRef,
    setEditorState: setState,
    renderedPositionPreferenceRef,
    onDocumentFeedbackTarget: () => undefined
  })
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
