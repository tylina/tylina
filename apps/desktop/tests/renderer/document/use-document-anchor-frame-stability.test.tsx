// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test } from 'vitest'

import type { IncrementalSvgFrame } from '../../../src/shared/document-intelligence'
import { createEditorCompileQueueRequest } from '../../../src/renderer/src/compile/flow'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { useDocumentAnchorFrameStability } from
  '../../../src/renderer/src/document/use-document-anchor-frame-stability'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

test('uses the target probed by the same compile frame before presentation', async () => {
  const source = 'Paragraph\n\n'
  const initial = createPendingCaretState(source)
  const controllerRef: {
    current: ReturnType<typeof useDocumentAnchorFrameStability> | null
  } = { current: null }
  const stateRef = { current: initial }
  root = createRoot(document.createElement('div'))

  function Harness(): null {
    const [state, setState] = useState(initial)
    const liveStateRef = useRef(state)
    liveStateRef.current = state
    stateRef.current = state
    controllerRef.current = useDocumentAnchorFrameStability({
      editorStateRef: liveStateRef,
      setEditorState(nextState) {
        liveStateRef.current =
          typeof nextState === 'function' ? nextState(liveStateRef.current) : nextState
        stateRef.current = liveStateRef.current
        setState(liveStateRef.current)
      }
    })
    return null
  }

  await act(async () => {
    root?.render(<Harness />)
  })
  const request = createEditorCompileQueueRequest(stateRef.current)
  const frame: IncrementalSvgFrame = {
    sourceRevision: request.sourceRevision,
    frameKind: 'diff-v1',
    byteLength: 1,
    frameBase64: 'AA==',
    probedDocumentTarget: null
  }

  let presentation: ReturnType<NonNullable<typeof controllerRef.current>> = 'present'
  act(() => {
    presentation = controllerRef.current?.(request, frame) ?? 'present'
  })

  expect(request.documentAnchorFrameProbe?.selectedSourceRange).toEqual(
    initial.selectedSourceRange
  )
  expect(request.documentAnchorFrameProbe).toMatchObject({
    requestKey: request.requestKey,
    sourceRevision: request.sourceRevision
  })
  expect(request.documentAnchorFrameProbe?.selectedSourceRange).toMatchObject({
    filePath: request.workspace.mainFilePath,
    start: { offset: source.length },
    end: { offset: source.length }
  })
  expect(presentation).toBe('replace-with-full-render')
  expect(stateRef.current.documentAnchor?.selectedSourceRange).toEqual(
    initial.selectedSourceRange
  )
  expect(stateRef.current.workspace.files[request.workspace.mainFilePath]?.contents)
    .toBe(source)
})

function createPendingCaretState(source: string): EditorState {
  const initial = createInitialEditorState(source)
  const filePath = initial.workspace.mainFilePath
  const offset = source.length
  return {
    ...applySelectedSourceRange(initial, {
      filePath,
      start: { path: filePath, offset, line: 2, column: 0 },
      end: { path: filePath, offset, line: 2, column: 0 }
    }),
    compileStatus: 'compiling'
  }
}
