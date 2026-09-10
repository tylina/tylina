// @vitest-environment happy-dom

import React, {
  act,
  type Dispatch,
  type SetStateAction
} from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type {
  DocumentNode,
  DocumentNodeKind,
  WorkspaceState
} from '@tylina/document-intelligence'
import { createEditorCompileQueueRequest } from '../../../../../packages/editor/src/compile/flow'
import {
  createEditorCompileWorkspace,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  useExternalEditTransition,
  type ExternalEditTransitionController
} from '../../../../../packages/editor/src/workspace/use-external-edit-transition'

const filePath = '/untitled/main.typ'
const dependencyPath = '/untitled/chapter.typ'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

describe('external edit transition controller', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  test('keeps canonical disk text final while presenting AST removal and addition frames', async () => {
    const beforeSource = '= Title\n\nOld first.\n\nOld second.\n'
    const afterSource = '= Title\n\nNew first.\n\nNew second.\n'
    const provider = createProvider()
    const harness = renderHarness({
      root,
      initialState: createRenderedState(beforeSource),
      provider,
      mode: 'nodes'
    })
    const refreshedState = createRefreshedState(harness.state(), afterSource)

    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(), refreshedState)
      await flushMicrotasks()
    })

    expect(harness.state().workspace.files[filePath]?.contents).toBe(afterSource)
    expect(harness.state().externalEditTransition).toMatchObject({
      phase: 'remove',
      phaseIndex: 0,
      phaseCount: 4
    })
    expect(createEditorCompileWorkspace(harness.state()).files[filePath]?.contents)
      .toBe('= Title\n\nOld first.\n\n\n')

    for (let index = 0; index < 4; index += 1) {
      const state = harness.state()
      const request = createEditorCompileQueueRequest(state)
      await act(async () => {
        harness.controller().handleCompileSettled(request, 'presented')
        await Promise.resolve()
      })
      await act(async () => {
        await vi.advanceTimersToNextTimerAsync()
      })
    }

    expect(harness.state().externalEditTransition).toBeNull()
    expect(harness.state().workspace.files[filePath]?.contents).toBe(afterSource)
    expect(provider.renderedSelectionBoxesForSourceRange).toHaveBeenCalled()
  })

  test('releases the preview when semantic planning times out, including late results', async () => {
    const planning = deferred<DocumentNode[]>()
    const provider = createProvider()
    provider.documentNodes.mockImplementation(() => planning.promise)
    const harness = renderHarness({ root, initialState: createRenderedState('Old.'), provider, mode: 'nodes' })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await act(async () => {
        harness.controller().applyExternalRefresh(harness.state(), createRefreshedState(harness.state(), 'New.'))
        await flushMicrotasks()
      })
      expect(harness.state().externalEditTransition?.phase).toBe('preparing')
      await act(async () => { await vi.advanceTimersByTimeAsync(1_501) })
      expect(harness.state().externalEditTransition?.phase).toBe('preparing')
      await act(async () => { await vi.advanceTimersByTimeAsync(8_500) })
      expect(harness.state().externalEditTransition).toBeNull()
      expect(harness.state().workspace.files[filePath]?.contents).toBe('New.')
      await act(async () => { planning.resolve([]); await flushMicrotasks() })
      expect(harness.state().externalEditTransition).toBeNull()
    } finally { error.mockRestore() }
  })

  test('keeps a slow real mapping eligible until the transition deadline', async () => {
    const mapping = deferred<Array<{ pageIndex: number; x: number; y: number; width: number; height: number }>>()
    const provider = createProvider()
    provider.renderedSelectionBoxesForSourceRange.mockImplementationOnce(() => mapping.promise)
    const harness = renderHarness({ root, initialState: createRenderedState('Old.'), provider, mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(), createRefreshedState(harness.state(), 'New.'))
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(700)
    })
    await act(async () => {
      mapping.resolve([{ pageIndex: 12, x: 10, y: 20, width: 100, height: 18 }])
      await flushMicrotasks()
    })
    expect(harness.controller().focusPageIndex).toBe(12)
    expect(harness.controller().revealKey).not.toBeNull()
    act(() => harness.controller().finish())
    expect(harness.controller().focusBoxes).toEqual([])
  })

  test('expires independently of compilation and resource refresh, then ignores late completion', async () => {
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'),
      provider: createProvider(), mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= Added\n'))
      await flushMicrotasks()
    })
    const request = createEditorCompileQueueRequest(harness.state())
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000) })
    expect(harness.state().externalEditTransition).not.toBeNull()
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(), { ...harness.state(), workspace: {
        ...harness.state().workspace, diskRevision: 'resource-published'
      } })
      await vi.advanceTimersByTimeAsync(4_001)
    })
    expect(harness.state().externalEditTransition).toBeNull()
    expect(harness.controller().focusBoxes).toEqual([])
    expect(harness.state().workspace.files[filePath]?.contents).toBe('= Existing\n\n= Added\n')
    expect(harness.state().workspace.diskRevision).toBe('resource-published')
    await act(async () => { harness.controller().handleCompileSettled(request, 'presented'); await flushMicrotasks() })
    expect(harness.controller().active).toBe(false)
  })

  test('removes orphaned focus boxes immediately when another editor action clears the preview', async () => {
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'),
      provider: createProvider(), mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= Added\n'))
      await flushMicrotasks()
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await flushMicrotasks()
    })
    // Render the compile receipt after React has installed its preview patch.
    await act(async () => {
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await flushMicrotasks()
    })
    expect(harness.controller().focusBoxes).toHaveLength(1)
    act(() => harness.update({ ...harness.state(), externalEditTransition: null }))
    expect(harness.controller().active).toBe(false)
    expect(harness.controller().focusBoxes).toEqual([])
    expect(harness.controller().revealKey).toBeNull()
  })

  test('checks the deadline after a background tab resumes without a timer callback', async () => {
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'),
      provider: createProvider(), mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= Added\n'))
      await flushMicrotasks()
    })
    act(() => {
      vi.setSystemTime(Date.now() + 60_000)
      window.dispatchEvent(new Event('focus'))
    })
    expect(harness.state().externalEditTransition).toBeNull()
    expect(harness.controller().focusBoxes).toEqual([])
  })

  test('a late mapping result from an earlier edit cannot cancel the current edit completion', async () => {
    const provider = createProvider()
    const mapping = deferred<Awaited<ReturnType<typeof provider.renderedSelectionBoxesForSourceRange>>>()
    provider.renderedSelectionBoxesForSourceRange.mockImplementationOnce(() => mapping.promise)
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'), provider, mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= First\n'))
      await flushMicrotasks()
    })
    await act(async () => {
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await vi.advanceTimersByTimeAsync(100)
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= First\n\n= Second\n'))
      await flushMicrotasks()
    })
    await act(async () => {
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await flushMicrotasks()
      mapping.resolve([])
      await flushMicrotasks()
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000) })
    expect(harness.state().externalEditTransition).toBeNull()
  })

  test('a late mapping receipt cannot finish a frame invalidated by a resource refresh', async () => {
    const provider = createProvider()
    const mapping = deferred<Awaited<ReturnType<typeof provider.renderedSelectionBoxesForSourceRange>>>()
    provider.renderedSelectionBoxesForSourceRange.mockImplementationOnce(() => mapping.promise)
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'), provider, mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= Added\n'))
      await flushMicrotasks()
    })
    await act(async () => {
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      harness.controller().applyExternalRefresh(harness.state(), { ...harness.state(), workspace: {
        ...harness.state().workspace, diskRevision: 'new-resources'
      } })
      await flushMicrotasks()
    })
    await act(async () => {
      mapping.resolve([])
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(4_000)
    })
    expect(harness.state().externalEditTransition).not.toBeNull()
    await act(async () => {
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(121)
    })
    expect(harness.state().externalEditTransition).toBeNull()
  })

  test('keeps an already planned source animation across a resource-only refresh', async () => {
    const harness = renderHarness({ root,
      initialState: createRenderedState('= Title\n\nOld first.\n\nOld second.\n'),
      provider: createProvider(), mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Title\n\nNew first.\n\nNew second.\n'))
      await flushMicrotasks()
    })
    const patch = harness.state().externalEditTransition!
    const refreshed = { ...harness.state(), workspace: { ...harness.state().workspace,
      sourceRevision: harness.state().workspace.sourceRevision + 1,
      resources: { '/untitled/export.pdf': { path: '/untitled/export.pdf', contentsBase64: 'JVBERi0=', kind: 'other' as const } } } }
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(), refreshed, ['/untitled/export.pdf'])
      await flushMicrotasks()
    })
    expect(harness.state().externalEditTransition).toEqual({ ...patch, draftRevision: patch.draftRevision + 1 })
    expect(harness.state().workspace.resources).toEqual(refreshed.workspace.resources)
    for (let frame = 0; frame < patch.phaseCount; frame++) {
      await act(async () => {
        harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
        await vi.advanceTimersToNextTimerAsync()
      })
    }
    expect(harness.state().externalEditTransition).toBeNull()
    expect(harness.state().workspace.files[filePath]?.contents).toBe('= Title\n\nNew first.\n\nNew second.\n')
  })

  test('finishes immediately before an explicit workspace navigation', async () => {
    const beforeSource = '= Title\n\nOld.\n'
    const afterSource = '= Title\n\nNew.\n'
    const harness = renderHarness({
      root,
      initialState: createRenderedState(beforeSource),
      provider: createProvider(),
      mode: 'nodes'
    })

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(harness.state(), afterSource)
      )
      await flushMicrotasks()
    })
    expect(harness.state().externalEditTransition).not.toBeNull()

    act(() => harness.controller().finish())

    expect(harness.state().externalEditTransition).toBeNull()
    expect(harness.state().workspace.files[filePath]?.contents).toBe(afterSource)
    expect(harness.controller().focusBoxes).toEqual([])
  })

  test('keeps the presented focus box until the next frame mapping is ready', async () => {
    const provider = createProvider()
    const nextBoxes = deferred<Awaited<
      ReturnType<typeof provider.renderedSelectionBoxesForSourceRange>
    >>()
    provider.renderedSelectionBoxesForSourceRange
      .mockResolvedValueOnce([{
        pageIndex: 0,
        x: 10,
        y: 20,
        width: 100,
        height: 18
      }])
      .mockImplementationOnce(() => nextBoxes.promise)
    const harness = renderHarness({
      root,
      initialState: createRenderedState('= Title\n\nOld first.\n\nOld second.\n'),
      provider,
      mode: 'nodes'
    })

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(
          harness.state(),
          '= Title\n\nNew first.\n\nNew second.\n'
        )
      )
      await flushMicrotasks()
    })
    expect(harness.controller().focusBoxes).toHaveLength(1)
    expect(harness.controller().phase).toBe('remove')
    const firstRevealKey = harness.controller().revealKey

    await act(async () => {
      harness.controller().handleCompileSettled(
        createEditorCompileQueueRequest(harness.state()),
        'presented'
      )
      await vi.advanceTimersToNextTimerAsync()
    })

    expect(provider.renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(2)
    expect(harness.controller().focusBoxes).toHaveLength(1)
    expect(harness.controller().phase).toBe('remove')

    await act(async () => {
      nextBoxes.resolve([{
        pageIndex: 2,
        x: 10,
        y: 42,
        width: 120,
        height: 18
      }])
      await flushMicrotasks()
    })
    expect(harness.controller().focusBoxes).toEqual([
      expect.objectContaining({ pageIndex: 2, y: 42 })
    ])
    expect(harness.controller().revealKey).not.toBe(firstRevealKey)
  })

  test.each(['empty', 'timeout'] as const)('retains the last mapped box when the next frame mapping is %s', async (outcome) => {
    const provider = createProvider()
    provider.renderedSelectionBoxesForSourceRange.mockResolvedValueOnce([
      { pageIndex: 0, x: 10, y: 20, width: 100, height: 18 }
    ]).mockImplementationOnce(() => outcome === 'empty' ? Promise.resolve([]) : new Promise(() => {}))
    const harness = renderHarness({ root,
      initialState: createRenderedState('= Title\n\nOld first.\n\nOld second.\n'), provider, mode: 'nodes' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Title\n\nNew first.\n\nNew second.\n'))
      await flushMicrotasks()
    })
    const previous = harness.controller().focusBoxes
    expect(previous).toHaveLength(1)
    await act(async () => {
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await vi.advanceTimersToNextTimerAsync()
      await vi.advanceTimersByTimeAsync(501)
    })
    expect(harness.controller().focusBoxes).toEqual(previous)
    act(() => harness.controller().finish())
    expect(harness.controller().focusBoxes).toEqual([])
  })

  test('focuses the terminal mapped page when generated output repeats the edited source', async () => {
    const provider = createProvider()
    provider.renderedSelectionBoxesForSourceRange.mockResolvedValueOnce([
      {
        pageIndex: 0,
        x: 24,
        y: 70,
        width: 120,
        height: 14
      },
      {
        pageIndex: 7,
        x: 38,
        y: 52,
        width: 180,
        height: 28
      }
    ])
    const harness = renderHarness({
      root,
      initialState: createRenderedState('= Existing\n'),
      provider,
      mode: 'nodes'
    })

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= Added\n')
      )
      await flushMicrotasks()
    })
    await act(async () => {
      harness.controller().handleCompileSettled(
        createEditorCompileQueueRequest(harness.state()),
        'presented'
      )
      await flushMicrotasks()
    })

    expect(harness.controller().focusBoxes.map(({ pageIndex }) => pageIndex))
      .toEqual([0, 7])
    expect(harness.controller().focusPageIndex).toBe(7)
  })

  test('keeps complete feedback while a replacement transition is planning', async () => {
    const provider = createProvider()
    const harness = renderHarness({
      root,
      initialState: createRenderedState('= Title\n\nOld paragraph.\n'),
      provider,
      mode: 'nodes'
    })

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(
          harness.state(),
          '= Title\n\nFirst replacement.\n'
        )
      )
      await flushMicrotasks()
    })
    expect(harness.controller().focusBoxes).toHaveLength(1)
    expect(harness.controller().phase).toBe('remove')

    const planning = deferred<void>()
    provider.documentNodes.mockImplementation(async ({
      workspace,
      filePath: requestedFilePath
    }: {
      workspace: WorkspaceState
      filePath: string
    }) => {
      await planning.promise
      return createNodes(
        workspace.files[requestedFilePath]?.contents ?? '',
        workspace.sourceRevision
      )
    })
    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(
          harness.state(),
          '= Title\n\nSecond replacement.\n'
        )
      )
    })

    expect(harness.state().externalEditTransition?.phase).toBe('preparing')
    expect(harness.controller().focusBoxes).toHaveLength(1)
    expect(harness.controller().phase).toBe('remove')

    await act(async () => {
      planning.resolve()
      await flushMicrotasks()
    })
  })

  test('applies the external baseline immediately when animation is disabled', async () => {
    const beforeSource = 'Before\n'
    const afterSource = 'After\n'
    const provider = createProvider()
    const harness = renderHarness({
      root,
      initialState: createRenderedState(beforeSource),
      provider,
      mode: 'off'
    })
    const refreshedState = createRefreshedState(harness.state(), afterSource)

    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(), refreshedState)
    })

    expect(harness.state().workspace.files[filePath]?.contents).toBe(afterSource)
    expect(harness.state().externalEditTransition).toBeNull()
    expect(provider.documentNodes).not.toHaveBeenCalled()
  })

  test('discards an empty-document anchor before animating an external rewrite', async () => {
    const beforeSource = ''
    const afterSource = '= Written by AI\n'
    const provider = createProvider()
    const initialState = createRenderedState(beforeSource)
    initialState.documentAnchor = {
      kind: 'document-anchor-preview',
      selectedSourceRange: createSourceRangeForSelection({
        source: beforeSource,
        mainFilePath: filePath,
        selection: { start: 0, end: 0 }
      })!,
      anchorSource: '\n'
    }
    const harness = renderHarness({
      root,
      initialState,
      provider,
      mode: 'adaptive'
    })

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(harness.state(), afterSource)
      )
      await flushMicrotasks()
    })

    expect(harness.state().workspace.files[filePath]?.contents).toBe(afterSource)
    expect(harness.state().documentAnchor).toBeNull()
    expect(harness.state().externalEditTransition).toMatchObject({
      phase: 'add',
      typing: true
    })
    expect(createEditorCompileWorkspace(harness.state()).files[filePath]?.contents)
      .not.toBe('\n')
    expect(provider.documentNodes).toHaveBeenCalledTimes(2)
  })

  test('animates the changed Typst dependency reported by the watcher', async () => {
    const provider = createProvider()
    const initialState = createRenderedState('= Main\n')
    initialState.workspace.files[dependencyPath] = {
      path: dependencyPath,
      contents: 'Old chapter.\n'
    }
    const harness = renderHarness({
      root,
      initialState,
      provider,
      mode: 'nodes'
    })
    const refreshedState = createRefreshedFileState(
      harness.state(),
      dependencyPath,
      'New chapter.\n'
    )

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        refreshedState,
        [dependencyPath]
      )
      await flushMicrotasks()
    })

    expect(harness.state().workspace.files[dependencyPath]?.contents)
      .toBe('New chapter.\n')
    expect(harness.state().externalEditTransition?.filePath).toBe(dependencyPath)
    expect(provider.documentNodes).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: dependencyPath })
    )
  })

  test('preserves an active transition when a later refresh only confirms the disk revision', async () => {
    const provider = createProvider()
    const harness = renderHarness({
      root,
      initialState: createRenderedState('Before\n'),
      provider,
      mode: 'nodes'
    })
    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(harness.state(), 'After\n')
      )
      await flushMicrotasks()
    })
    expect(harness.state().externalEditTransition).not.toBeNull()

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        {
          ...harness.state(),
          workspace: {
            ...harness.state().workspace,
            diskRevision: 'confirmed'
          }
        }
      )
    })

    expect(harness.state().externalEditTransition?.phase).toBe('remove')
    expect(harness.state().workspace.diskRevision).toBe('confirmed')
  })

  test('widens adaptive typing batches when a rendered frame is slow', async () => {
    const beforeSource = 'Before\n'
    const afterSource = 'Before\n\nTyping\n'
    const provider = createProvider()
    const harness = renderHarness({
      root,
      initialState: createRenderedState(beforeSource),
      provider,
      mode: 'adaptive'
    })

    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(harness.state(), afterSource)
      )
      await flushMicrotasks()
    })

    expect(harness.state().externalEditTransition).toMatchObject({
      phase: 'add',
      phaseIndex: 0,
      typing: true
    })
    expect(createEditorCompileWorkspace(harness.state()).files[filePath]?.contents)
      .toBe('Before\n\nT\n')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150)
      harness.controller().handleCompileSettled(
        createEditorCompileQueueRequest(harness.state()),
        'presented'
      )
      await flushMicrotasks()
    })
    expect(harness.controller().focusBoxes).toHaveLength(1)

    await act(async () => {
      await vi.advanceTimersToNextTimerAsync()
    })

    expect(harness.state().externalEditTransition?.phaseIndex).toBeGreaterThan(0)
    expect(harness.state().externalEditTransition?.typing).toBe(true)
    expect(harness.controller().focusBoxes).toHaveLength(1)
    expect(createEditorCompileWorkspace(harness.state()).files[filePath]?.contents)
      .not.toBe('Before\n\nT\n')
  })

  test('shares a motion identity only within one provider-backed typing node', async () => {
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'),
      provider: createProvider(), mode: 'adaptive' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= First heading\n\n= Second heading\n'))
      await flushMicrotasks()
    })
    const keys = new Map<number, string>()
    while (harness.state().externalEditTransition) {
      const patch = harness.state().externalEditTransition!
      await act(async () => {
        harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
        await flushMicrotasks()
      })
      const key = harness.controller().focusMotionKey
      expect(key).toBeTypeOf('string')
      const start = patch.focusRange.start.offset
      if (keys.has(start)) expect(key).toBe(keys.get(start))
      else keys.set(start, key!)
      await act(async () => { await vi.advanceTimersToNextTimerAsync() })
    }
    expect(new Set(keys.values()).size).toBe(2)
    expect(harness.controller().focusMotionKey).toBeNull()
  })

  test('lets the final typing highlight finish its extension after a slow compile receipt', async () => {
    const harness = renderHarness({ root, initialState: createRenderedState('= Existing\n'),
      provider: createProvider(), mode: 'adaptive' })
    await act(async () => {
      harness.controller().applyExternalRefresh(harness.state(),
        createRefreshedState(harness.state(), '= Existing\n\n= Added heading\n'))
      await flushMicrotasks()
    })
    while (harness.state().externalEditTransition!.phaseIndex < harness.state().externalEditTransition!.phaseCount - 1) {
      await act(async () => {
        harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
        await vi.advanceTimersToNextTimerAsync()
      })
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
      harness.controller().handleCompileSettled(createEditorCompileQueueRequest(harness.state()), 'presented')
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(harness.controller().active).toBe(true)
    expect(harness.controller().focusBoxes).toHaveLength(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(21) })
    expect(harness.controller().active).toBe(false)
  })

  test('skips failed typing checkpoints without changing canonical external text', async () => {
    const afterSource = 'Before\n\nTyping\n'
    const provider = createProvider()
    const harness = renderHarness({
      root,
      initialState: createRenderedState('Before\n'),
      provider,
      mode: 'adaptive'
    })
    await act(async () => {
      harness.controller().applyExternalRefresh(
        harness.state(),
        createRefreshedState(harness.state(), afterSource)
      )
      await flushMicrotasks()
    })

    await act(async () => {
      harness.controller().handleCompileSettled(
        createEditorCompileQueueRequest(harness.state()),
        'failed'
      )
      await vi.advanceTimersToNextTimerAsync()
    })

    expect(harness.state().workspace.files[filePath]?.contents).toBe(afterSource)
    expect(harness.state().externalEditTransition).toMatchObject({
      phaseIndex: 2,
      typing: true
    })
    expect(createEditorCompileWorkspace(harness.state()).files[filePath]?.contents)
      .toBe('Before\n\nTyp\n')
  })
})

function renderHarness({
  root,
  initialState,
  provider,
  mode
}: {
  root: Root
  initialState: EditorState
  provider: ReturnType<typeof createProvider>
  mode: 'adaptive' | 'nodes' | 'off'
}): {
  state(): EditorState
  controller(): ExternalEditTransitionController
  update(state: EditorState): void
} {
  let update!: (state: EditorState) => void
  let currentState = initialState
  let currentController: ExternalEditTransitionController | null = null

  function Harness(): null {
    const [state, setState] = React.useState(initialState)
    update = setState
    const stateRef = React.useRef(state)
    stateRef.current = state
    currentState = state
    const replaceEditorState = React.useCallback((nextState: EditorState) => {
      setState(nextState)
    }, [])
    currentController = useExternalEditTransition({
      provider,
      mode,
      editorState: state,
      editorStateRef: stateRef,
      setEditorState: setState as Dispatch<SetStateAction<EditorState>>,
      replaceEditorState
    })
    return null
  }

  act(() => root.render(<Harness />))
  return {
    update: (state) => update(state),
    state: () => currentState,
    controller: () => currentController!
  }
}

function createProvider() {
  return {
    documentNodes: vi.fn(async ({
      workspace,
      filePath: requestedFilePath
    }: {
      workspace: WorkspaceState
      filePath: string
    }) => createNodes(
      workspace.files[requestedFilePath]?.contents ?? '',
      workspace.sourceRevision
    )),
    renderedSelectionBoxesForSourceRange: vi.fn(async () => [{
      pageIndex: 0,
      x: 10,
      y: 20,
      width: 100,
      height: 18
    }])
  }
}

function createRenderedState(source: string): EditorState {
  const state = createInitialEditorState(source)
  return {
    ...state,
    compileStatus: 'success',
    preview: {
      ...state.preview,
      kind: 'typst'
    }
  }
}

function createRefreshedState(state: EditorState, source: string): EditorState {
  return createRefreshedFileState(state, filePath, source)
}

function createRefreshedFileState(
  state: EditorState,
  changedFilePath: string,
  source: string
): EditorState {
  return {
    ...state,
    workspace: {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [changedFilePath]: { path: changedFilePath, contents: source }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }
}

function createNodes(source: string, sourceRevision: number): DocumentNode[] {
  return source
    .split('\n\n')
    .map((text) => text.replace(/\n+$/u, ''))
    .filter(Boolean)
    .map((text) => node({
      kind: text.startsWith('=') ? 'heading' : 'paragraph',
      source,
      sourceRevision,
      text
    }))
}

function node({
  kind,
  source,
  sourceRevision,
  text,
}: {
  kind: DocumentNodeKind
  source: string
  sourceRevision: number
  text: string
}): DocumentNode {
  const startOffset = source.indexOf(text)
  const endOffset = startOffset + text.length
  return {
    id: `${kind}:${startOffset}`,
    sourceRevision,
    moveScope: 'root',
    kind,
    preview: text,
    range: {
      filePath,
      start: { path: filePath, offset: startOffset, line: 0, column: startOffset },
      end: { path: filePath, offset: endOffset, line: 0, column: endOffset }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await Promise.resolve()
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}
