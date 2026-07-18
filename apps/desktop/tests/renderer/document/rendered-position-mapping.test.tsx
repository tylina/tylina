// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyDocumentPointTargetResolution,
  applyRenderedSvgPages,
  applySelectedRenderedSelectionBoxes,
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
  test('retains the last successful selection boxes until the expanded range is mapped', async () => {
    const source = 'Alpha beta'
    const rendered = renderState(createInitialEditorState(source))
    const initialRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: 5 }
    })!
    const expandedRange = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: source.length }
    })!
    const initialBox = { pageIndex: 0, x: 20, y: 40, width: 45, height: 14 }
    const expandedBox = { pageIndex: 0, x: 20, y: 40, width: 92, height: 14 }
    const initialState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, initialRange),
      [initialBox]
    )
    let resolveExpandedBoxes: ((boxes: typeof expandedBox[]) => void) | null = null
    const renderedSelectionBoxesForSourceRange = vi.fn((request: { endOffset: number }) =>
      request.endOffset === initialRange.end.offset
        ? Promise.resolve([initialBox])
        : new Promise<typeof expandedBox[]>((resolve) => {
            resolveExpandedBoxes = resolve
          })
    )
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn(),
      renderedPositionsForSourceOffset: vi.fn(),
      renderedSelectionBoxesForSourceRange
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
          range={initialRange}
        />
      )
      await Promise.resolve()
    })
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([initialBox])

    await act(async () => {
      controlRef.current?.selectRange(expandedRange)
    })
    expect(controlRef.current?.state.selectedRenderedSelectionBoxes).toEqual([])
    expect(controlRef.current?.selectionMappingPending).toBe(true)
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([initialBox])

    await act(async () => {
      resolveExpandedBoxes?.([expandedBox])
      await Promise.resolve()
    })
    expect(controlRef.current?.selectionMappingPending).toBe(false)
    expect(controlRef.current?.presentedSelectionBoxes).toEqual([expandedBox])
  })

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
      pageIndex: 0,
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
        workspaceRootPath: rendered.workspace.rootPath,
        filePath: range.filePath,
        offset: range.start.offset,
        pageIndex: 0,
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

    const editedSource = '= H!eading'
    const editedRange = createSourceRangeForSelection({
      source: editedSource,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 4, end: 4 }
    })!
    const editedOutlinePosition = { ...outlinePosition, x: 34 }
    const editedBodyPosition = { ...bodyPosition, x: 86 }
    renderedPositionsForSourceOffset.mockResolvedValue([
      editedOutlinePosition,
      editedBodyPosition
    ])

    await act(async () => {
      controlRef.current?.applyCompiledEdit(editedSource, editedRange)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(controlRef.current?.state.selectedRenderedPositions).toEqual([
      editedBodyPosition,
      editedOutlinePosition
    ])
  })
})

interface MappingHarnessControl {
  state: EditorState
  presentedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  selectionMappingPending: boolean
  clickOccurrence(preference: DocumentRenderedPositionPreference): void
  applyCompiledEdit(source: string, range: NonNullable<EditorState['selectedSourceRange']>): void
  selectRange(range: NonNullable<EditorState['selectedSourceRange']>): void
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
  const presentation = useDocumentRenderedFeedbackMapping({
    documentIntelligence,
    editorState: state,
    editorStateRef: stateRef,
    setEditorState: setState,
    renderedPositionPreferenceRef,
    onDocumentFeedbackTarget: () => undefined
  })
  controlRef.current = {
    state,
    presentedSelectionBoxes: presentation.selectionBoxes,
    selectionMappingPending: presentation.selectionMappingPending,
    clickOccurrence(preference) {
      renderedPositionPreferenceRef.current = preference
      setState((currentState) => applyDocumentPointTargetResolution(
        currentState,
        range,
        { kind: 'text', range }
      ))
    },
    applyCompiledEdit(source, nextRange) {
      setState((currentState) => applyRenderedSvgPages({
        ...currentState,
        workspace: {
          ...currentState.workspace,
          sourceRevision: currentState.workspace.sourceRevision + 1,
          files: {
            ...currentState.workspace.files,
            [nextRange.filePath]: { path: nextRange.filePath, contents: source }
          }
        },
        selectedSourceRange: nextRange
      }, currentState.preview.svgPages))
    },
    selectRange(nextRange) {
      setState((currentState) => applySelectedSourceRange(currentState, nextRange))
    }
  }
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
