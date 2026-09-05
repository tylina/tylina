// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'

import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'
import { createEditorCompileQueueRequest } from '../../../../../packages/editor/src/compile/flow'
import {
  applyDocumentPlaceholderAnchorRange,
  applySelectedSourceRange,
  createInitialEditorState,
  guardDocumentAnchorPageCount,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { useDocumentAnchorFrameStability } from
  '../../../../../packages/editor/src/document/use-document-anchor-frame-stability'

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
  const { controllerRef, stateRef } = await mountStabilityHarness(initial)
  const request = createEditorCompileQueueRequest(stateRef.current)
  const frame: IncrementalSvgFrame = {
    sourceRevision: request.sourceRevision,
    pageCount: 1,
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

test('rejects a page-count-changing anchor before the frame is presented', async () => {
  const source = '#rect[]'
  const initial = createInitialEditorState(source)
  const filePath = initial.workspace.mainFilePath
  const previousRange = {
    filePath,
    start: { path: filePath, offset: 0, line: 0, column: 0 },
    end: { path: filePath, offset: 0, line: 0, column: 0 }
  }
  const offset = '#rect['.length
  const range = {
    filePath,
    start: { path: filePath, offset, line: 0, column: offset },
    end: { path: filePath, offset, line: 0, column: offset }
  }
  const guarded = guardDocumentAnchorPageCount(
    applyDocumentPlaceholderAnchorRange(
      applySelectedSourceRange(initial, previousRange),
      range,
      { pageCountMismatchDirection: 'right' }
    ),
    1
  )
  const resolveDocumentTargetMove = vi.fn()
  const { controllerRef, stateRef } = await mountStabilityHarness(
    { ...guarded, compileStatus: 'compiling' },
    { current: resolveDocumentTargetMove }
  )
  const request = createEditorCompileQueueRequest(stateRef.current)
  const frame: IncrementalSvgFrame = {
    sourceRevision: request.sourceRevision,
    pageCount: 2,
    frameKind: 'diff-v1',
    byteLength: 1,
    frameBase64: 'AA=='
  }

  let presentation: ReturnType<NonNullable<typeof controllerRef.current>> = 'present'
  act(() => {
    presentation = controllerRef.current?.(request, frame) ?? 'present'
  })

  expect(presentation).toBe('replace-with-full-render')
  expect(stateRef.current.documentAnchor).toBeNull()
  expect(stateRef.current.selectedSourceRange).toEqual(previousRange)
  expect(resolveDocumentTargetMove).toHaveBeenCalledOnce()
  expect(resolveDocumentTargetMove).toHaveBeenCalledWith('right', 'character')
})

async function mountStabilityHarness(
  initial: EditorState,
  resolveDocumentTargetMoveRef?: {
    current: ((direction: 'left' | 'right' | 'up' | 'down', granularity: 'character') => void) | null
  }
): Promise<{
  controllerRef: {
    current: ReturnType<typeof useDocumentAnchorFrameStability> | null
  }
  stateRef: { current: EditorState }
}> {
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
      resolveDocumentTargetMoveRef,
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
  return { controllerRef, stateRef }
}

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
