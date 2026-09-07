// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { DocumentBlockControlMode } from '@tylina/editor-host/editor-settings'
import { useDocumentContextChrome } from '../../../../../packages/editor/src/document/use-document-context-chrome'
import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  toggleDocumentFileInvisible,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

describe('useDocumentContextChrome', () => {
  test('resolves the current caret block once and keeps pointer movement provider-free', async () => {
    const base = createCompiledState('Paragraph')
    const filePath = base.workspace.mainFilePath
    const caretRange = sourceRange(filePath, 2, 2)
    const contextRange = sourceRange(filePath, 0, 9)
    const state = applySelectedRenderedPositions(
      applySelectedSourceRange(base, caretRange),
      [{ pageIndex: 0, x: 20, y: 24, height: 12, kind: 'text' }]
    )
    const documentTargetForHit = vi.fn()
    const inspectDocumentContext = vi.fn().mockResolvedValue({
      kind: 'paragraph',
      range: contextRange,
      styles: []
    })
    const renderedSelectionBoxesForSourceRange = vi.fn().mockResolvedValue([
      { pageIndex: 0, x: 10, y: 20, width: 50, height: 12 }
    ])
    await renderHarness(state, {
      documentTargetForHit,
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange
    })

    expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent)
      .toBe('paragraph')
    expect(container!.querySelector('[data-testid="target-activation"]')?.textContent)
      .toBe('caret')
    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
    expect(inspectDocumentContext).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      startOffset: 2,
      endOffset: 2
    })
    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(1)
    expect(documentTargetForHit).not.toHaveBeenCalled()

    await clickWithoutDwell('[data-testid="probe-one"]')
    await clickWithoutDwell('[data-testid="probe-two"]')
    await advanceHoverTime(500)

    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(1)
    expect(documentTargetForHit).not.toHaveBeenCalled()
  })

  test('keeps disk-only workspace metadata out of automatic caret inspection requests', async () => {
    const base = createCompiledState('Paragraph')
    const filePath = base.workspace.mainFilePath
    const state = {
      ...applySelectedRenderedPositions(
        applySelectedSourceRange(base, sourceRange(filePath, 2, 2)),
        [{ pageIndex: 0, x: 20, y: 24, height: 12, kind: 'text' as const }]
      ),
      workspace: {
        ...base.workspace,
        rootAccess: 'filesystem' as const,
        filePaths: [filePath, '/project/assets/disk-only.png'],
        resources: {
          '/project/assets/disk-only.png': {
            path: '/project/assets/disk-only.png',
            kind: 'image' as const
          }
        }
      }
    }
    const inspectDocumentContext = vi.fn().mockResolvedValue(null)
    await renderHarness(state, {
      documentTargetForHit: vi.fn(),
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn()
    })

    const request = inspectDocumentContext.mock.calls[0]?.[0]
    expect(request?.workspace.resources).toEqual({})
    expect(request?.workspace).not.toHaveProperty('filePaths')
  })

  test('disables ordinary block target work while preserving the independent selection path', async () => {
    const base = createCompiledState('Paragraph')
    const filePath = base.workspace.mainFilePath
    const caretRange = sourceRange(filePath, 2, 2)
    const state = applySelectedRenderedPositions(
      applySelectedSourceRange(base, caretRange),
      [{ pageIndex: 0, x: 20, y: 24, height: 12, kind: 'text' }]
    )
    const documentTargetForHit = vi.fn()
    const inspectDocumentContext = vi.fn()
    const renderedSelectionBoxesForSourceRange = vi.fn()
    await renderHarness(state, {
      documentTargetForHit,
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange
    }, 'off')

    await clickWithoutDwell('[data-testid="probe-one"]')
    await advanceHoverTime(500)

    expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent).toBe('')
    expect(documentTargetForHit).not.toHaveBeenCalled()
    expect(inspectDocumentContext).not.toHaveBeenCalled()
    expect(renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
  })

  test('starts delayed hover provider work only after 500ms without pointer movement', async () => {
    const state = createCompiledState('Paragraph')
    const documentTargetForHit = vi.fn().mockResolvedValue(null)
    await renderHarness(state, {
      documentTargetForHit,
      inspectDocumentContext: vi.fn(),
      renderedSelectionBoxesForSourceRange: vi.fn()
    }, 'hover-delayed')

    await clickWithoutDwell('[data-testid="probe-one"]')
    await advanceHoverTime(499)
    expect(documentTargetForHit).not.toHaveBeenCalled()

    await clickWithoutDwell('[data-testid="probe-two"]')
    await advanceHoverTime(499)
    expect(documentTargetForHit).not.toHaveBeenCalled()

    await advanceHoverTime(1)
    expect(documentTargetForHit).toHaveBeenCalledTimes(1)
    expect(documentTargetForHit.mock.calls[0][0].hit.pagePoint).toEqual({ x: 20, y: 1 })
  })

  test('coalesces rapid immediate hover probes to the latest pointer position', async () => {
    const state = createCompiledState('Paragraph')
    const firstProbe = createDeferredDocumentHitTarget()
    const latestProbe = createDeferredDocumentHitTarget()
    const documentTargetForHit = vi.fn()
      .mockReturnValueOnce(firstProbe.promise)
      .mockReturnValueOnce(latestProbe.promise)
    await renderHarness(state, {
      documentTargetForHit,
      inspectDocumentContext: vi.fn(),
      renderedSelectionBoxesForSourceRange: vi.fn()
    }, 'hover')

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[data-testid="probe-one"]')?.click()
      container!.querySelector<HTMLButtonElement>('[data-testid="probe-two"]')?.click()
      container!.querySelector<HTMLButtonElement>('[data-testid="probe-three"]')?.click()
      await Promise.resolve()
    })

    expect(documentTargetForHit).toHaveBeenCalledTimes(1)

    await act(async () => {
      firstProbe.resolve(null)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(documentTargetForHit).toHaveBeenCalledTimes(2)
    expect(documentTargetForHit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hit: expect.objectContaining({
          pagePoint: { x: 40, y: 1 }
        })
      })
    )

    await act(async () => {
      latestProbe.resolve(null)
      await Promise.resolve()
    })
  })

  test('immediate hover uses a revision-bound hit and reuses context inside the same AST block', async () => {
    const state = createCompiledState('Paragraph')
    const filePath = state.workspace.mainFilePath
    const triggerRange = sourceRange(filePath, 1, 2)
    const contextRange = sourceRange(filePath, 0, 9)
    const documentTargetForHit = vi.fn().mockResolvedValue(textHitTarget(triggerRange))
    const inspectDocumentContext = vi.fn().mockResolvedValue({
      kind: 'paragraph',
      range: contextRange,
      styles: []
    })
    const renderedSelectionBoxesForSourceRange = vi.fn().mockResolvedValue([
      { pageIndex: 0, x: 10, y: 20, width: 50, height: 12 }
    ])
    await renderHarness(state, {
      documentTargetForHit,
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange
    }, 'hover')

    await clickWithoutDwell('[data-testid="probe-one"]')
    expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent).toBe('paragraph')
    expect(documentTargetForHit.mock.calls[0][0].hit).toMatchObject({
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: state.workspace.sourceRevision
    })

    await clickWithoutDwell('[data-testid="probe-two"]')
    expect(documentTargetForHit).toHaveBeenCalledTimes(2)
    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
    expect(inspectDocumentContext).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      startOffset: 1,
      endOffset: 2
    })
    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(1)
  })

  test('inspects the exact provider-backed selection without pointer activity', async () => {
    const base = createCompiledState('*strong*')
    const filePath = base.workspace.mainFilePath
    const range = sourceRange(filePath, 1, 7)
    const state = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, range),
      [{ pageIndex: 0, x: 12, y: 18, width: 42, height: 10 }]
    )
    const inspectDocumentContext = vi.fn().mockResolvedValue({
      kind: 'paragraph',
      range,
      styles: ['strong']
    })
    await renderHarness(state, {
      documentTargetForHit: vi.fn(),
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn()
    })

    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent).toBe('strong')
    expect(inspectDocumentContext).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      startOffset: 1,
      endOffset: 7,
      includeStructuralActions: true
    })
  })

  test('coalesces slow selection discovery to the newest selection and ignores obsolete results', async () => {
    const base = createCompiledState('alpha beta gamma')
    const filePath = base.workspace.mainFilePath
    const selected = (start: number, end: number) => applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, sourceRange(filePath, start, end)),
      [{ pageIndex: 0, x: 12, y: 18, width: 42, height: 10 }]
    )
    const first = deferred<Awaited<ReturnType<ContextTestApi['inspectDocumentContext']>>>()
    const inspectDocumentContext = vi.fn().mockImplementationOnce(() => first.promise)
      .mockResolvedValue({ kind: 'paragraph', range: sourceRange(filePath, 11, 16), styles: ['emphasis'] })
    const api = { documentTargetForHit: vi.fn(), inspectDocumentContext, renderedSelectionBoxesForSourceRange: vi.fn() }
    await renderHarness(selected(0, 5), api)
    for (const range of [[6, 10], [11, 16]]) await act(async () => {
      root!.render(<Harness state={selected(range[0], range[1])} api={api} mode="caret" />)
    })
    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
    await act(async () => { first.resolve({ kind: 'paragraph', range: sourceRange(filePath, 0, 5), styles: ['strong'] }) })
    expect(inspectDocumentContext).toHaveBeenCalledTimes(2)
    expect(inspectDocumentContext.mock.calls[1][0]).toMatchObject({ startOffset: 11, endOffset: 16 })
    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent).toBe('emphasis')
  })

  test('a replacement provider starts inspecting without waiting for the previous provider', async () => {
    const base = createCompiledState('alpha')
    const state = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, sourceRange(base.workspace.mainFilePath, 0, 5)),
      [{ pageIndex: 0, x: 12, y: 18, width: 42, height: 10 }]
    )
    const pending = deferred<Awaited<ReturnType<ContextTestApi['inspectDocumentContext']>>>()
    const api = { documentTargetForHit: vi.fn(), inspectDocumentContext: vi.fn(() => pending.promise), renderedSelectionBoxesForSourceRange: vi.fn() }
    await renderHarness(state, api)
    const replacement = { ...api, inspectDocumentContext: vi.fn().mockResolvedValue(null) }
    await act(async () => { root!.render(<Harness state={state} api={replacement} mode="caret" />) })
    expect(replacement.inspectDocumentContext).toHaveBeenCalledOnce()
    await act(async () => { pending.resolve(null) })
  })

  test('defers semantic selection inspection until pointer drag selection settles', async () => {
    const base = createCompiledState('alpha beta gamma')
    const filePath = base.workspace.mainFilePath
    const firstRange = sourceRange(filePath, 0, 5)
    const finalRange = sourceRange(filePath, 0, 10)
    const firstState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, firstRange),
      [{ pageIndex: 0, x: 12, y: 18, width: 42, height: 10 }]
    )
    const finalState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, finalRange),
      [{ pageIndex: 0, x: 12, y: 18, width: 70, height: 10 }]
    )
    const inspectDocumentContext = vi.fn().mockResolvedValue({
      kind: 'paragraph',
      range: finalRange,
      styles: []
    })
    const api = {
      documentTargetForHit: vi.fn(),
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn()
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <Harness
          state={firstState}
          api={api}
          mode="caret"
          selectionInspectionSuspension="drag"
        />
      )
      await Promise.resolve()
    })
    await act(async () => {
      root?.render(
        <Harness
          state={finalState}
          api={api}
          mode="caret"
          selectionInspectionSuspension="drag"
        />
      )
      await Promise.resolve()
    })

    expect(inspectDocumentContext).not.toHaveBeenCalled()

    await act(async () => {
      root?.render(
        <Harness
          state={finalState}
          api={api}
          mode="caret"
          selectionInspectionSuspension={null}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
    expect(inspectDocumentContext).toHaveBeenCalledWith({
      workspace: finalState.workspace,
      filePath,
      startOffset: 0,
      endOffset: 10,
      includeStructuralActions: true
    })
  })

  test('retains the function context through inline editing and its refresh', async () => {
    const source = '#stack(dir: ltr)[One]'
    const base = createCompiledState(source)
    const filePath = base.workspace.mainFilePath
    const range = sourceRange(filePath, 0, source.length)
    const state = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, range),
      [{ pageIndex: 0, x: 12, y: 18, width: 70, height: 10 }]
    )
    let resolveRefresh: ((context: {
      kind: 'paragraph'
      range: typeof range
      styles: ['emphasis']
    }) => void) | null = null
    const refresh = new Promise<{
      kind: 'paragraph'
      range: typeof range
      styles: ['emphasis']
    }>((resolve) => { resolveRefresh = resolve })
    const inspectDocumentContext = vi.fn()
      .mockResolvedValueOnce({ kind: 'paragraph', range, styles: ['strong'] })
      .mockReturnValueOnce(refresh)
    const api = {
      documentTargetForHit: vi.fn(),
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn()
    }
    await renderHarness(state, api)
    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent)
      .toBe('strong')

    await act(async () => {
      root?.render(
        <Harness
          state={state}
          api={api}
          mode="caret"
          selectionInspectionSuspension="inline-edit"
        />
      )
    })
    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent)
      .toBe('strong')

    await act(async () => {
      root?.render(<Harness state={state} api={api} mode="caret" />)
    })
    expect(inspectDocumentContext).toHaveBeenCalledTimes(2)
    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent)
      .toBe('strong')

    await act(async () => {
      resolveRefresh?.({ kind: 'paragraph', range, styles: ['emphasis'] })
      await refresh
    })
    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent)
      .toBe('emphasis')
  })

  test('clears existing selection chrome when its file becomes Invisible', async () => {
    const base = createCompiledState('*strong*')
    const filePath = base.workspace.mainFilePath
    const range = sourceRange(filePath, 1, 7)
    const state = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(base, range),
      [{ pageIndex: 0, x: 12, y: 18, width: 42, height: 10 }]
    )
    const inspectDocumentContext = vi.fn().mockResolvedValue({
      kind: 'paragraph',
      range,
      styles: ['strong']
    })
    const api = {
      documentTargetForHit: vi.fn(),
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn()
    }
    await renderHarness(state, api)

    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent)
      .toBe('strong')

    await act(async () => {
      root?.render(
        <Harness state={toggleDocumentFileInvisible(state, filePath)} api={api} mode="caret" />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container!.querySelector('[data-testid="selection-styles"]')?.textContent).toBe('')
    expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent).toBe('')
    expect(inspectDocumentContext).toHaveBeenCalledTimes(1)
  })

  test('retains the last valid block when a later Document probe has no semantic target', async () => {
    const state = createCompiledState('Paragraph followed by whitespace')
    const filePath = state.workspace.mainFilePath
    const firstTrigger = sourceRange(filePath, 1, 2)
    const firstContext = sourceRange(filePath, 0, 9)
    const documentTargetForHit = vi.fn()
      .mockResolvedValueOnce(textHitTarget(firstTrigger))
      .mockResolvedValueOnce(null)
    const inspectDocumentContext = vi.fn().mockResolvedValue({
      kind: 'paragraph',
      range: firstContext,
      styles: []
    })
    await renderHarness(state, {
      documentTargetForHit,
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([
        { pageIndex: 0, x: 10, y: 20, width: 50, height: 12 }
      ])
    }, 'hover')

    await clickWithoutDwell('[data-testid="probe-one"]')
    await clickWithoutDwell('[data-testid="probe-two"]')

    expect(documentTargetForHit).toHaveBeenCalledTimes(2)
    expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent)
      .toBe('paragraph')
  })

  test('does not expose hover controls for an Invisible file', async () => {
    const mainFilePath = '/project/main.typ'
    const templateFilePath = '/project/template.typ'
    const state = applyRenderedSvgPages(createInitialEditorStateFromWorkspace(
      createWorkspaceState({
        rootPath: '/project',
        mainFilePath,
        files: {
          [mainFilePath]: 'Main',
          [templateFilePath]: 'Template'
        }
      })
    ), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }])
    const inspectDocumentContext = vi.fn()
    await renderHarness(state, {
      documentTargetForHit: vi.fn().mockResolvedValue(
        textHitTarget(sourceRange(templateFilePath, 1, 1))
      ),
      inspectDocumentContext,
      renderedSelectionBoxesForSourceRange: vi.fn()
    }, 'hover')

    await clickWithoutDwell('[data-testid="probe-one"]')

    expect(inspectDocumentContext).not.toHaveBeenCalled()
    expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent).toBe('')
  })

  test.each(['invisibleSource', 'providerCoarse'] as const)(
    'does not inspect a provider-classified %s point target',
    async (kind) => {
      const state = createCompiledState('Paragraph')
      const range = sourceRange(state.workspace.mainFilePath, 1, 2)
      const inspectDocumentContext = vi.fn()
      await renderHarness(state, {
        documentTargetForHit: vi.fn().mockResolvedValue({
          hitRange: range,
          target: { kind, range }
        }),
        inspectDocumentContext,
        renderedSelectionBoxesForSourceRange: vi.fn()
      }, 'hover')

      await clickWithoutDwell('[data-testid="probe-one"]')

      expect(inspectDocumentContext).not.toHaveBeenCalled()
      expect(container!.querySelector('[data-testid="hover-kind"]')?.textContent).toBe('')
    }
  )
})

async function renderHarness(
  state: EditorState,
  api: ContextTestApi,
  mode: DocumentBlockControlMode = 'caret'
): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(<Harness state={state} api={api} mode={mode} />)
    await Promise.resolve()
    await Promise.resolve()
  })
}

function Harness({
  state,
  api,
  mode,
  selectionInspectionSuspension = null
}: {
  state: EditorState
  api: ContextTestApi
  mode: DocumentBlockControlMode
  selectionInspectionSuspension?: 'drag' | 'inline-edit' | null
}) {
  const stateRef = useRef(state)
  stateRef.current = state
  const chrome = useDocumentContextChrome({
    api,
    state,
    stateRef,
    mode,
    selectionInspectionSuspension
  })
  return (
    <div>
      <button
        data-testid="probe-one"
        onClick={() => chrome.inspectHover({ pageIndex: 0, pagePoint: { x: 1, y: 1 } })}
      />
      <button
        data-testid="probe-two"
        onClick={() => chrome.inspectHover({ pageIndex: 0, pagePoint: { x: 20, y: 1 } })}
      />
      <button
        data-testid="probe-three"
        onClick={() => chrome.inspectHover({ pageIndex: 0, pagePoint: { x: 40, y: 1 } })}
      />
      <span data-testid="hover-kind">{chrome.hoverTarget?.context.kind}</span>
      <span data-testid="target-activation">{chrome.hoverTarget?.activation}</span>
      <span data-testid="selection-styles">{chrome.selectionContext?.styles.join(',')}</span>
    </div>
  )
}

type ContextTestApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForHit'
  | 'inspectDocumentContext'
  | 'renderedSelectionBoxesForSourceRange'
>

async function clickWithoutDwell(selector: string): Promise<void> {
  await act(async () => {
    container!.querySelector<HTMLButtonElement>(selector)?.click()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function advanceHoverTime(milliseconds: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
    await Promise.resolve()
    await Promise.resolve()
  })
}

function createCompiledState(source: string): EditorState {
  return applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
  }])
}

function createDeferredDocumentHitTarget() {
  let resolve!: (target: ReturnType<typeof textHitTarget> | null) => void
  const promise = new Promise<ReturnType<typeof textHitTarget> | null>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function textHitTarget(range: ReturnType<typeof sourceRange>) {
  return { hitRange: range, target: { kind: 'text' as const, range } }
}

function sourceRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}
