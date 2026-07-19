// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'

import type { IncrementalSvgFrame } from '../../../src/shared/document-intelligence'
import {
  useEditorCompileQueue,
  type EditorCompileQueueController
} from '../../../src/renderer/src/compile/use-compile-queue'
import {
  createInitialLoadingEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

interface DeferredFrame {
  resolve(frame: IncrementalSvgFrame): void
}

interface CompileHarness {
  controller: EditorCompileQueueController
  editorState: EditorState
  setEditorState(updater: (state: EditorState) => EditorState): void
}

const mountedRoots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) {
      root.unmount()
    }
  })
})

describe('editor compile queue', () => {
  test('keeps a produced incremental frame until the DOM renderer acknowledges it', async () => {
    const compileRequests: Array<{
      workspace: EditorState['workspace']
      full: boolean
      deferred: DeferredFrame
    }> = []
    let harness: CompileHarness | null = null
    const initialState = createInitialLoadingEditorState('First')
    const container = document.createElement('div')
    const root = createRoot(container)
    const documentIntelligence = {
      compileToIncrementalSvgFrame({
        workspace,
        full
      }: {
        workspace: EditorState['workspace']
        full: boolean
      }) {
        return new Promise<IncrementalSvgFrame>((resolve) => {
          compileRequests.push({ workspace, full, deferred: { resolve } })
        })
      }
    }
    mountedRoots.push(root)

    function Harness(): null {
      const [editorState, setEditorState] = useState(initialState)
      const editorStateRef = useRef(editorState)
      editorStateRef.current = editorState
      const controller = useEditorCompileQueue({
        documentIntelligence,
        editorState,
        editorStateRef,
        setEditorState,
        hasLoadedWorkspaceSession: true,
        isBrowsingWorkspaceWithoutMain: false
      })

      harness = {
        controller,
        editorState,
        setEditorState(updater) {
          setEditorState((currentState) => {
            const nextState = updater(currentState)
            editorStateRef.current = nextState
            return nextState
          })
        }
      }
      return null
    }

    await act(async () => {
      root.render(<Harness />)
    })
    expect(compileRequests).toHaveLength(1)

    act(() => {
      requireHarness(harness).setEditorState((state) => ({
        ...state,
        workspace: {
          ...state.workspace,
          sourceRevision: state.workspace.sourceRevision + 1,
          files: {
            ...state.workspace.files,
            [state.workspace.mainFilePath]: {
              path: state.workspace.mainFilePath,
              contents: 'Second'
            }
          }
        }
      }))
    })

    await act(async () => {
      compileRequests[0]?.deferred.resolve({
        sourceRevision: 0,
        frameKind: 'new',
        frameBase64: btoa('new,first'),
        byteLength: 'new,first'.length
      })
      await Promise.resolve()
    })

    expect(
      requireHarness(harness).controller.incrementalSvgRenderJob?.frame.sourceRevision
    ).toBe(0)
    expect(compileRequests).toHaveLength(1)

    const firstJob = requireHarness(harness).controller.incrementalSvgRenderJob
    expect(firstJob).not.toBeNull()
    if (!firstJob) {
      return
    }

    await act(async () => {
      requireHarness(harness).controller.handleIncrementalSvgRenderResult(firstJob.request, {
        sourceRevision: 0,
        pages: [{
          pageIndex: 0,
          pageSize: { width: 160, height: 90 },
          pageOffset: { x: 0, y: 0 }
        }]
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(compileRequests).toHaveLength(2)
    expect(compileRequests[1]?.workspace.sourceRevision).toBe(1)
    expect(requireHarness(harness).editorState.workspace.sourceRevision).toBe(1)
    expect(requireHarness(harness).editorState.preview.snapshot.sourceRevision).toBe(0)
    expect(requireHarness(harness).editorState.compileStatus).toBe('compiling')
  })
})

function requireHarness(harness: CompileHarness | null): CompileHarness {
  if (!harness) {
    throw new Error('compile harness is not mounted')
  }
  return harness
}
