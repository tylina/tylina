// @vitest-environment happy-dom

import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'
import {
  useEditorCompileQueue,
  type EditorCompileQueueController
} from '../../../../../packages/editor/src/compile/use-compile-queue'
import {
  applyDocumentPlaceholderAnchorRange,
  applySelectedSourceRange,
  createInitialEditorState,
  createInitialLoadingEditorState,
  guardDocumentAnchorPageCount,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { useDocumentAnchorFrameStability } from
  '../../../../../packages/editor/src/document/use-document-anchor-frame-stability'
import { IncrementalSvgRenderInterruptedError } from
  '../../../../../packages/editor/src/document/preview-pane-types'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

interface DeferredFrame {
  reject(error: Error): void
  resolve(frame: IncrementalSvgFrame): void
}

interface CompileHarness {
  controller: EditorCompileQueueController
  editorState: EditorState
  setEditorState(updater: (state: EditorState) => EditorState): void
  replaceCompileProvider(): void
}

interface CompileRequest {
  workspace: EditorState['workspace']
  full: boolean
  documentTargetProbe?: {
    filePath: string
    offset: number
  }
  deferred: DeferredFrame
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
  test('a save acknowledgement keeps the pending frame when canonical compile input is unchanged', async () => {
    const initial = createInitialLoadingEditorState('Main document')
    initial.workspace.diskRevision = 'disk-before'
    const mounted = await mountCompileHarness(initial)
    await act(async () => {
      requireHarness(mounted.harness).setEditorState((state) => ({ ...state,
        workspace: { ...state.workspace, diskRevision: 'disk-after' }
      }))
      mounted.compileRequests[0].deferred.resolve(createFrame(initial.workspace.sourceRevision, 'old', 'old'))
    })
    expect(mounted.compileRequests).toHaveLength(1)
    expect(requireHarness(mounted.harness).controller.incrementalSvgRenderJob?.request.workspace.diskRevision).toBe('disk-before')
  })
  test('external disk invalidation with a new source revision discards the old frame and schedules a new one', async () => {
    const initial = createInitialLoadingEditorState('Main document')
    initial.workspace.diskRevision = 'disk-before'
    const mounted = await mountCompileHarness(initial)
    await act(async () => {
      requireHarness(mounted.harness).setEditorState((state) => ({ ...state,
        workspace: { ...state.workspace, diskRevision: 'disk-after', sourceRevision: state.workspace.sourceRevision + 1 }
      }))
      mounted.compileRequests[0].deferred.resolve(createFrame(initial.workspace.sourceRevision, 'old', 'old'))
    })
    expect(requireHarness(mounted.harness).controller.incrementalSvgRenderJob).toBeNull()
    expect(mounted.compileRequests).toHaveLength(2)
    expect(mounted.compileRequests[1].workspace.diskRevision).toBe('disk-after')
  })
  test.each(['rootPath', 'mainFilePath'] as const)('starts a fresh queue on %s change while the old compiler is blocked', async (field) => {
    const mounted = await mountCompileHarness(createInitialEditorState('First document'))
    const old = mounted.compileRequests[0]!
    await act(async () => {
      requireHarness(mounted.harness).setEditorState((state) => ({
        ...state,
        workspace: { ...state.workspace, [field]: `${state.workspace[field]}-next` }
      }))
    })
    expect(mounted.compileRequests).toHaveLength(2)
    await act(async () => { old.deferred.resolve(createFrame(0, 'new', 'obsolete')) })
    expect(requireHarness(mounted.harness).controller.incrementalSvgRenderJob).toBeNull()
  })

  test('explicit cancellation clears newer queued presentation without losing its source or showing a failure', async () => {
    const mounted = await mountCompileHarness(createInitialEditorState('Original'))
    await act(async () => {
      requireHarness(mounted.harness).setEditorState((state) => ({
        ...state, workspace: { ...state.workspace, sourceRevision: 1 }
      }))
    })
    expect(mounted.compileRequests).toHaveLength(1)
    await act(async () => { mounted.compileRequests[0].deferred.reject(new EngineOperationCancelled()) })
    expect(mounted.compileRequests).toHaveLength(1)
    const cancelled = requireHarness(mounted.harness).editorState
    expect(cancelled.workspace.sourceRevision).toBe(1)
    expect(cancelled.compileStatus).toBe('idle')
    expect(cancelled.compileError).toBeNull()
    await act(async () => {
      requireHarness(mounted.harness).setEditorState((state) => ({
        ...state, workspace: { ...state.workspace, sourceRevision: 2 }
      }))
    })
    expect(mounted.compileRequests).toHaveLength(2)
    expect(mounted.compileRequests[1].workspace.sourceRevision).toBe(2)
  })

  test('does not present a canonical frame replaced by a stable anchor frame', async () => {
    const source = 'Paragraph\n\n'
    const mounted = await mountCompileHarness(createPendingCaretState(source), {
      anchorFrameStability: true
    })
    expect(mounted.compileRequests[0]?.documentTargetProbe).toEqual({
      filePath: mounted.compileRequests[0]?.workspace.mainFilePath,
      offset: source.length
    })

    await act(async () => {
      mounted.compileRequests[0]?.deferred.resolve({
        ...createFrame(0, 'diff-v1', 'canonical'),
        probedDocumentTarget: null
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(requireHarness(mounted.harness).controller.incrementalSvgRenderJob).toBeNull()
    expect(requireHarness(mounted.harness).editorState.documentAnchor).not.toBeNull()
    expect(
      requireHarness(mounted.harness).editorState.workspace.files[
        mounted.compileRequests[0]!.workspace.mainFilePath
      ]?.contents
    ).toBe(source)
    expect(mounted.compileRequests).toHaveLength(2)
    expect(mounted.compileRequests[1]?.full).toBe(true)
    expect(mounted.compileRequests[1]?.documentTargetProbe).toBeUndefined()
    expect(
      mounted.compileRequests[1]?.workspace.files[
        mounted.compileRequests[0]!.workspace.mainFilePath
      ]?.contents
    ).toBe(`${source}\u00A0`)

    await act(async () => {
      mounted.compileRequests[1]?.deferred.resolve(createFrame(1, 'new', 'anchor'))
      await Promise.resolve()
    })

    expect(
      requireHarness(mounted.harness).controller.incrementalSvgRenderJob?.frame.frameKind
    ).toBe('new')
  })

  test('presents a target-bearing canonical frame without a second compile', async () => {
    const source = 'Paragraph'
    const mounted = await mountCompileHarness(createPendingCaretState(source), {
      anchorFrameStability: true
    })
    const filePath = mounted.compileRequests[0]!.workspace.mainFilePath

    await act(async () => {
      mounted.compileRequests[0]?.deferred.resolve({
        ...createFrame(0, 'diff-v1', 'canonical'),
        probedDocumentTarget: {
          kind: 'text',
          range: {
            filePath,
            start: { path: filePath, offset: 0, line: 0, column: 0 },
            end: {
              path: filePath,
              offset: source.length,
              line: 0,
              column: source.length
            }
          }
        }
      })
      await Promise.resolve()
    })

    expect(mounted.compileRequests).toHaveLength(1)
    expect(
      requireHarness(mounted.harness).controller.incrementalSvgRenderJob?.frame.frameKind
    ).toBe('diff-v1')
    expect(requireHarness(mounted.harness).editorState.documentAnchor).toBeNull()
  })

  test('rejects a page-count-changing anchor before creating a DOM render job', async () => {
    const source = '#rect[]'
    const initial = createInitialEditorState(source)
    const filePath = initial.workspace.mainFilePath
    const offset = '#rect['.length
    const range = {
      filePath,
      start: { path: filePath, offset, line: 0, column: offset },
      end: { path: filePath, offset, line: 0, column: offset }
    }
    const guarded = guardDocumentAnchorPageCount(
      applyDocumentPlaceholderAnchorRange(
        applySelectedSourceRange(initial, range),
        range
      ),
      1
    )
    const mounted = await mountCompileHarness({
      ...guarded,
      compileStatus: 'compiling'
    }, { anchorFrameStability: true })

    await act(async () => {
      mounted.compileRequests[0]?.deferred.resolve({
        ...createFrame(1, 'diff-v1', 'anchor'),
        pageCount: 2
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(requireHarness(mounted.harness).controller.incrementalSvgRenderJob).toBeNull()
    expect(requireHarness(mounted.harness).editorState.documentAnchor).toBeNull()
    expect(requireHarness(mounted.harness).editorState.selectedSourceRange).toBeNull()
    expect(mounted.compileRequests).toHaveLength(2)
    expect(mounted.compileRequests[1]?.full).toBe(true)
    expect(mounted.compileRequests[1]?.workspace.files[filePath]?.contents).toBe(source)
  })

  test('does not recompile unchanged input when the provider adapter identity changes', async () => {
    const mounted = await mountCompileHarness(createInitialLoadingEditorState('Text'))
    const request = mounted.compileRequests[0]
    expect(request).toBeDefined()

    await act(async () => {
      request?.deferred.resolve(createFrame(0, 'new', 'initial'))
      await Promise.resolve()
    })
    const job = requireHarness(mounted.harness).controller.incrementalSvgRenderJob
    expect(job).not.toBeNull()
    if (!job) return

    await act(async () => {
      requireHarness(mounted.harness).controller.handleIncrementalSvgRenderResult(
        job.request,
        {
          sourceRevision: 0,
          pages: [{
            pageIndex: 0,
            pageSize: { width: 160, height: 90 },
            pageOffset: { x: 0, y: 0 }
          }]
        }
      )
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(mounted.compileRequests).toHaveLength(1)

    act(() => requireHarness(mounted.harness).replaceCompileProvider())
    expect(mounted.compileRequests).toHaveLength(1)
  })

  test('keeps a produced incremental frame until the DOM renderer acknowledges it', async () => {
    const onCompileSettled = vi.fn()
    const mounted = await mountCompileHarness(
      createInitialLoadingEditorState('First'),
      { onCompileSettled }
    )
    const { compileRequests } = mounted
    expect(compileRequests).toHaveLength(1)

    act(() => {
      requireHarness(mounted.harness).setEditorState((state) => ({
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
        pageCount: 1,
        frameKind: 'new',
        frameBase64: btoa('new,first'),
        byteLength: 'new,first'.length
      })
      await Promise.resolve()
    })

    expect(
      requireHarness(mounted.harness).controller.incrementalSvgRenderJob?.frame.sourceRevision
    ).toBe(0)
    expect(compileRequests).toHaveLength(1)
    expect(onCompileSettled).not.toHaveBeenCalled()

    const firstJob = requireHarness(mounted.harness).controller.incrementalSvgRenderJob
    expect(firstJob).not.toBeNull()
    if (!firstJob) {
      return
    }

    await act(async () => {
      requireHarness(mounted.harness).controller.handleIncrementalSvgRenderResult(
        firstJob.request,
        {
          sourceRevision: 0,
          pages: [{
            pageIndex: 0,
            pageSize: { width: 160, height: 90 },
            pageOffset: { x: 0, y: 0 }
          }]
        }
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(compileRequests).toHaveLength(2)
    expect(compileRequests[1]?.workspace.sourceRevision).toBe(1)
    expect(requireHarness(mounted.harness).editorState.workspace.sourceRevision).toBe(1)
    expect(requireHarness(mounted.harness).editorState.preview.snapshot.sourceRevision).toBe(0)
    expect(requireHarness(mounted.harness).editorState.compileStatus).toBe('compiling')
    expect(onCompileSettled).toHaveBeenCalledWith(
      firstJob.request,
      'presented'
    )
  })

  test('coalesces rapid source composition previews to the latest draft', async () => {
    const mounted = await mountCompileHarness(createInitialLoadingEditorState(''))
    const { compileRequests } = mounted
    expect(compileRequests).toHaveLength(1)

    act(() => {
      requireHarness(mounted.harness).setEditorState((state) => ({
        ...state,
        sourceComposition: {
          kind: 'source-composition-preview',
          filePath: state.workspace.mainFilePath,
          startModelVersion: 1,
          currentModelVersion: 2,
          draftSource: '神',
          originalDocumentAnchor: state.documentAnchor
        },
        documentAnchor: null
      }))
    })
    act(() => {
      requireHarness(mounted.harness).setEditorState((state) => ({
        ...state,
        sourceComposition: {
          kind: 'source-composition-preview',
          filePath: state.workspace.mainFilePath,
          startModelVersion: 1,
          currentModelVersion: 3,
          draftSource: '神奇',
          originalDocumentAnchor:
            state.sourceComposition?.originalDocumentAnchor ?? state.documentAnchor
        },
        documentAnchor: null
      }))
    })
    expect(compileRequests).toHaveLength(1)

    await act(async () => {
      compileRequests[0]?.deferred.resolve(createFrame(1, 'new', 'anchor'))
      await Promise.resolve()
    })
    const anchorJob = requireHarness(mounted.harness).controller.incrementalSvgRenderJob
    expect(anchorJob).not.toBeNull()
    if (!anchorJob) return

    await act(async () => {
      requireHarness(mounted.harness).controller.handleIncrementalSvgRenderResult(
        anchorJob.request,
        {
          sourceRevision: 1,
          pages: [{
            pageIndex: 0,
            pageSize: { width: 160, height: 90 },
            pageOffset: { x: 0, y: 0 }
          }]
        }
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(compileRequests).toHaveLength(2)
    expect(
      compileRequests[1]?.workspace.files[
        requireHarness(mounted.harness).editorState.workspace.mainFilePath
      ]?.contents
    ).toBe('神奇')
    expect(requireHarness(mounted.harness).editorState.workspace.sourceRevision).toBe(0)
  })

  test('requests another full frame when the initial render is interrupted', async () => {
    const mounted = await mountCompileHarness(createInitialLoadingEditorState('Text'))
    const { compileRequests } = mounted
    expect(compileRequests).toHaveLength(1)
    expect(compileRequests[0]?.full).toBe(true)

    await act(async () => {
      compileRequests[0]?.deferred.resolve(createFrame(0, 'new', 'initial'))
      await Promise.resolve()
    })
    const interruptedJob = requireHarness(
      mounted.harness
    ).controller.incrementalSvgRenderJob
    expect(interruptedJob).not.toBeNull()
    if (!interruptedJob) return

    await act(async () => {
      requireHarness(mounted.harness).controller.handleIncrementalSvgRenderError(
        interruptedJob.request,
        new IncrementalSvgRenderInterruptedError()
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(compileRequests).toHaveLength(2)
    expect(compileRequests[1]?.full).toBe(true)
    expect(compileRequests[1]?.workspace.sourceRevision).toBe(0)
  })

  test('retries a failed full render once before reporting a preview error', async () => {
    const mounted = await mountCompileHarness(createInitialLoadingEditorState('Text'))
    const { compileRequests } = mounted
    await act(async () => {
      compileRequests[0]?.deferred.resolve(createFrame(0, 'new', 'initial'))
      await Promise.resolve()
    })
    const firstJob = requireHarness(mounted.harness).controller.incrementalSvgRenderJob
    expect(firstJob).not.toBeNull()
    if (!firstJob) return

    await act(async () => {
      requireHarness(mounted.harness).controller.handleIncrementalSvgRenderError(
        firstJob.request,
        new Error('renderer unavailable')
      )
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(compileRequests).toHaveLength(2)
    expect(compileRequests[1]?.full).toBe(true)

    await act(async () => {
      compileRequests[1]?.deferred.resolve(createFrame(0, 'new', 'retry'))
      await Promise.resolve()
    })
    const retryJob = requireHarness(mounted.harness).controller.incrementalSvgRenderJob
    expect(retryJob).not.toBeNull()
    if (!retryJob) return

    await act(async () => {
      requireHarness(mounted.harness).controller.handleIncrementalSvgRenderError(
        retryJob.request,
        new Error('renderer still unavailable')
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(compileRequests).toHaveLength(2)
    expect(requireHarness(mounted.harness).editorState.compileStatus).toBe(
      'first-render-failed'
    )
    expect(requireHarness(mounted.harness).editorState.compileError).toBe(
      'Preview rendering failed: renderer still unavailable'
    )
  })
})

async function mountCompileHarness(
  initialState: EditorState,
  options: {
    anchorFrameStability?: boolean
    onCompileSettled?: Parameters<typeof useEditorCompileQueue>[0]['onCompileSettled']
  } = {}
): Promise<{
  compileRequests: CompileRequest[]
  harness: { current: CompileHarness | null }
}> {
  const compileRequests: CompileRequest[] = []
  const harness: { current: CompileHarness | null } = { current: null }
  const container = document.createElement('div')
  const root = createRoot(container)
  const createCompileProvider = () => ({
    compileToIncrementalSvgFrame({
      workspace,
      full,
      documentTargetProbe
    }: {
      workspace: EditorState['workspace']
      full: boolean
      documentTargetProbe?: {
        filePath: string
        offset: number
      }
    }) {
      return new Promise<IncrementalSvgFrame>((resolve, reject) => {
        compileRequests.push({
          workspace,
          full,
          documentTargetProbe,
          deferred: { resolve, reject }
        })
      })
    }
  })
  mountedRoots.push(root)

  function Harness(): null {
    const [editorState, setEditorState] = useState(initialState)
    const [documentIntelligence, setDocumentIntelligence] =
      useState(createCompileProvider)
    const editorStateRef = useRef(editorState)
    editorStateRef.current = editorState
    const resolveAnchorFramePresentation = useDocumentAnchorFrameStability({
      editorStateRef,
      setEditorState
    })
    const controller = useEditorCompileQueue({
      documentIntelligence,
      editorState,
      editorStateRef,
      setEditorState,
      hasLoadedWorkspaceSession: true,
      isBrowsingWorkspaceWithoutMain: false,
      resolveFramePresentation: options.anchorFrameStability
        ? resolveAnchorFramePresentation
        : undefined,
      onCompileSettled: options.onCompileSettled
    })

    harness.current = {
      controller,
      editorState,
      setEditorState(updater) {
        setEditorState((currentState) => {
          const nextState = updater(currentState)
          editorStateRef.current = nextState
          return nextState
        })
      },
      replaceCompileProvider() {
        setDocumentIntelligence(createCompileProvider())
      }
    }
    return null
  }

  await act(async () => {
    root.render(<Harness />)
  })
  return { compileRequests, harness }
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

function createFrame(
  sourceRevision: number,
  frameKind: IncrementalSvgFrame['frameKind'],
  payload: string
): IncrementalSvgFrame {
  const framePayload = `${frameKind},${payload}`
  return {
    sourceRevision,
    pageCount: 1,
    frameKind,
    frameBase64: btoa(framePayload),
    byteLength: framePayload.length
  }
}

function requireHarness(harness: { current: CompileHarness | null }): CompileHarness {
  if (!harness.current) {
    throw new Error('compile harness is not mounted')
  }
  return harness.current
}
