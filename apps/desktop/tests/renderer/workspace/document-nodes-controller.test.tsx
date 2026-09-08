// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  applyRenderedSvgPages,
  createEditorCompileWorkspace,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { projectWorkspaceSourceChange } from '../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  type DocumentNodeMoveOutcome,
  useDocumentNodesController
} from '../../../../../packages/editor/src/workspace/use-document-nodes-controller'
import { createDeferred } from '../test-support/deferred'
import { createTestNodeRange } from '../test-support/source-range'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useDocumentNodesController>
  state: EditorState
  setState: Dispatch<SetStateAction<EditorState>>
} | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  runtime?.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
  container = null
  root = null
  runtime = null
  harness = null
})

describe('document nodes controller', () => {
  test('previews a provider move plan and reuses it for the canonical drop', async () => {
    const source = '= One\n\nTwo'
    const nextSource = 'Two\n\n= One'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>canonical</text></svg>'
    }])
    const range = createTestNodeRange(initial, source)
    const api = createApi({
      edits: [{ startOffset: 0, endOffset: source.length, replacement: nextSource }],
      selectionStartOffset: 5,
      selectionEndOffset: nextSource.length
    })
    await renderHarness(initial, api)
    const request = {
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision,
      range,
      nodeId: 'root.0',
      targetId: 'root.1',
      position: 'after' as const
    }

    await act(async () => {
      await harness?.controller.previewNodeMove(request)
    })
    expect(harness?.state.documentNodeDragPreview?.draftSource).toBe(nextSource)

    expect(readSource()).toBe(source)
    expect(createEditorCompileWorkspace(harness!.state).files[
      initial.workspace.mainFilePath
    ]?.contents).toBe(nextSource)
    expect(api.prepareDocumentNodeMove).toHaveBeenCalledOnce()
    expect(api.validateWorkspace).toHaveBeenCalledOnce()

    act(() => harness?.setState((current) => applyRenderedSvgPages(current, [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>draft</text></svg>'
    }])))
    expect(harness?.state.compileStatus).toBe('success')
    expect(harness?.state.preview.snapshot.sourceRevision).toBe(
      harness!.state.workspace.sourceRevision + 1
    )

    let outcome: DocumentNodeMoveOutcome | undefined
    await act(async () => {
      outcome = await harness?.controller.moveNode(request)
    })

    expect(outcome).toEqual({ status: 'applied' })
    expect(readSource()).toBe(nextSource)
    expect(harness?.state.documentNodeDragPreview).toBeNull()
    expect(harness?.state.compileStatus).toBe('compiling')
    expect(api.prepareDocumentNodeMove).toHaveBeenCalledOnce()
  })

  test('keeps the dragged node border and remaps it onto each compiled draft', async () => {
    const source = '= One\n\nTwo'
    const nextSource = 'Two\n\n= One'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>canonical</text></svg>'
    }])
    const range = createTestNodeRange(initial, source)
    const canonicalBoxes = [{ pageIndex: 0, x: 2, y: 3, width: 30, height: 10 }]
    const draftBoxes = [{ pageIndex: 0, x: 5, y: 60, width: 30, height: 10 }]
    const api = createApi({
      edits: [{ startOffset: 0, endOffset: source.length, replacement: nextSource }],
      selectionStartOffset: 5,
      selectionEndOffset: nextSource.length
    })
    api.renderedSelectionBoxesForSourceRange = vi.fn(async (request) =>
      request.workspace.files[request.filePath]?.contents === nextSource
        ? draftBoxes
        : canonicalBoxes
    )
    await renderHarness(initial, api)

    await act(async () => {
      harness?.controller.previewNode(range)
      await Promise.resolve()
    })
    expect(harness?.controller.previewBoxes).toEqual(canonicalBoxes)

    await act(async () => {
      await harness?.controller.previewNodeMove({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range,
        nodeId: 'root.0',
        targetId: 'root.1',
        position: 'after'
      })
    })
    expect(harness?.controller.previewBoxes).toEqual(canonicalBoxes)

    await act(async () => {
      harness?.setState((current) => applyRenderedSvgPages(current, [{
        pageIndex: 0,
        pageSize: { width: 100, height: 100 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>draft</text></svg>'
      }]))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(harness?.controller.previewBoxes).toEqual(draftBoxes)
    expect(api.renderedSelectionBoxesForSourceRange).toHaveBeenLastCalledWith({
      workspace: expect.objectContaining({
        sourceRevision: initial.workspace.sourceRevision + 1,
        files: expect.objectContaining({
          [initial.workspace.mainFilePath]: expect.objectContaining({ contents: nextSource })
        })
      }),
      filePath: initial.workspace.mainFilePath,
      startOffset: 5,
      endOffset: nextSource.length
    })
  })

  test('cancels a node move draft without changing canonical source', async () => {
    const source = '= One\n\nTwo'
    const initial = createInitialEditorState(source)
    const range = createTestNodeRange(initial, source)
    const api = createApi({
      edits: [{ startOffset: 0, endOffset: source.length, replacement: 'Two\n\n= One' }],
      selectionStartOffset: 5,
      selectionEndOffset: source.length
    })
    await renderHarness(initial, api)

    await act(async () => {
      await harness?.controller.previewNodeMove({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range,
        nodeId: 'root.0',
        targetId: 'root.1',
        position: 'after'
      })
    })
    expect(harness?.state.documentNodeDragPreview).not.toBeNull()
    act(() => harness?.controller.cancelNodeMovePreview())

    expect(readSource()).toBe(source)
    expect(harness?.state.documentNodeDragPreview).toBeNull()
  })

  test('coalesces drag candidates into one active and the latest pending move plan', async () => {
    const source = 'One\n\nTwo\n\nThree'
    const initial = createInitialEditorState(source)
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 3 }
    })!
    const firstPlan = createDeferred<Awaited<
      ReturnType<TylinaApi['documentIntelligence']['prepareDocumentNodeMove']>
    >>()
    const finalSource = 'Two\n\nThree\n\nOne'
    const finalPlan = {
      edits: [{ startOffset: 0, endOffset: source.length, replacement: finalSource }],
      selectionStartOffset: finalSource.length - 3,
      selectionEndOffset: finalSource.length
    }
    const api = createApi(null)
    api.prepareDocumentNodeMove = vi.fn((request) => request.targetId === 'root.1'
      ? firstPlan.promise
      : Promise.resolve(finalPlan))
    await renderHarness(initial, api)
    const request = (targetId: string) => ({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision,
      range,
      nodeId: 'root.0',
      targetId,
      position: 'after' as const
    })

    let finalPreview: Promise<void> | undefined
    act(() => {
      void harness?.controller.previewNodeMove(request('root.1'))
      void harness?.controller.previewNodeMove(request('root.2'))
      finalPreview = harness?.controller.previewNodeMove(request('root.3'))
    })
    expect(api.prepareDocumentNodeMove).toHaveBeenCalledOnce()

    await act(async () => {
      firstPlan.resolve({
        edits: [{ startOffset: 0, endOffset: source.length, replacement: 'Two\n\nOne\n\nThree' }],
        selectionStartOffset: 5,
        selectionEndOffset: 8
      })
      await finalPreview
    })

    expect(api.prepareDocumentNodeMove).toHaveBeenCalledTimes(2)
    expect(api.prepareDocumentNodeMove).toHaveBeenLastCalledWith(
      expect.objectContaining({ targetId: 'root.3' })
    )
    expect(harness?.state.documentNodeDragPreview?.draftSource).toBe(finalSource)
    expect(readSource()).toBe(source)
  })

  test('keeps the active candidate when drag returns to it before planning completes', async () => {
    const source = 'One\n\nTwo\n\nThree'
    const firstSource = 'Two\n\nOne\n\nThree'
    const initial = createInitialEditorState(source)
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 3 }
    })!
    const firstPlan = createDeferred<Awaited<
      ReturnType<TylinaApi['documentIntelligence']['prepareDocumentNodeMove']>
    >>()
    const api = createApi(null)
    api.prepareDocumentNodeMove = vi.fn(() => firstPlan.promise)
    await renderHarness(initial, api)
    const request = (targetId: string) => ({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision,
      range,
      nodeId: 'root.0',
      targetId,
      position: 'after' as const
    })

    let returnedPreview: Promise<void> | undefined
    act(() => {
      void harness?.controller.previewNodeMove(request('root.1'))
      void harness?.controller.previewNodeMove(request('root.2'))
      returnedPreview = harness?.controller.previewNodeMove(request('root.1'))
    })

    await act(async () => {
      firstPlan.resolve({
        edits: [{ startOffset: 0, endOffset: source.length, replacement: firstSource }],
        selectionStartOffset: 5,
        selectionEndOffset: 8
      })
      await returnedPreview
    })

    expect(api.prepareDocumentNodeMove).toHaveBeenCalledOnce()
    expect(harness?.state.documentNodeDragPreview?.draftSource).toBe(firstSource)
    expect(readSource()).toBe(source)
  })

  test('applies one provider move plan as one undoable canonical transaction', async () => {
    const source = '= One\n\nTwo'
    const nextSource = 'Two\n\n= One'
    const initial = createInitialEditorState(source)
    const originalRange = createTestNodeRange(initial, source)
    const requestDocumentFocus = vi.fn()
    const api = createApi({
      edits: [{ startOffset: 0, endOffset: source.length, replacement: nextSource }],
      selectionStartOffset: 5,
      selectionEndOffset: nextSource.length
    })
    await renderHarness(
      applySelectedSourceRange(initial, originalRange),
      api,
      { requestDocumentFocus }
    )

    let outcome: DocumentNodeMoveOutcome | undefined
    await act(async () => {
      outcome = await harness?.controller.moveNode({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range: originalRange,
        nodeId: 'root.0',
        targetId: 'root.1',
        position: 'after'
      })
    })

    expect(outcome).toEqual({ status: 'applied' })
    expect(readSource()).toBe(nextSource)
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(5)
    expect(harness?.state.selectedSourceRange?.end.offset).toBe(nextSource.length)
    expect(requestDocumentFocus).toHaveBeenCalledOnce()

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
    expect(harness?.state.selectedSourceRange).toEqual(originalRange)

    await act(async () => {
      await runtime?.repository.redo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(nextSource)
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(5)
    expect(harness?.state.selectedSourceRange?.end.offset).toBe(nextSource.length)
  })

  test('duplicates a provider-confirmed node below as one undoable transaction', async () => {
    const source = 'Alpha\n\nBeta'
    const duplicatedSource = 'Alpha\n\nAlpha\n\nBeta'
    const initial = createInitialEditorState(source)
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 5 }
    })!
    const requestDocumentFocus = vi.fn()
    const duplicatePlan = {
      edits: [{ startOffset: 5, endOffset: 5, replacement: '\n\nAlpha' }],
      selectionStartOffset: 7,
      selectionEndOffset: 12
    }
    const api = createApi(null, [], null, duplicatePlan)
    await renderHarness(initial, api, { requestDocumentFocus })

    let outcome: DocumentNodeMoveOutcome | undefined
    await act(async () => {
      outcome = await harness?.controller.duplicateNodeBelow({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range,
        nodeId: 'root.0'
      })
    })
    expect(outcome).toEqual({ status: 'applied' })

    expect(api.prepareDocumentNodeDuplicate).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ sourceRevision: initial.workspace.sourceRevision }),
      filePath: initial.workspace.mainFilePath,
      nodeId: 'root.0'
    })
    expect(readSource()).toBe(duplicatedSource)
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(7)
    expect(harness?.state.selectedSourceRange?.end.offset).toBe(12)
    expect(requestDocumentFocus).toHaveBeenCalledOnce()

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
    expect(harness?.state.selectedSourceRange).toEqual(range)
  })

  test('changes a provider-confirmed list hierarchy as one undoable transaction', async () => {
    const source = '- Parent\n- Child'
    const nextSource = '- Parent\n  - Child'
    const initial = createInitialEditorState(source)
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 9, end: source.length }
    })!
    const requestDocumentFocus = vi.fn()
    const hierarchyPlan = {
      edits: [{ startOffset: 9, endOffset: 9, replacement: '  ' }],
      selectionStartOffset: 11,
      selectionEndOffset: nextSource.length
    }
    const api = createApi(null, [], hierarchyPlan)
    await renderHarness(initial, api, { requestDocumentFocus })

    let outcome: DocumentNodeMoveOutcome | undefined
    await act(async () => {
      outcome = await harness?.controller.changeNodeHierarchy({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range,
        nodeId: 'root.1',
        direction: 'indent'
      })
    })

    expect(outcome).toEqual({ status: 'applied' })
    expect(api.prepareDocumentNodeHierarchyChange).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ sourceRevision: initial.workspace.sourceRevision }),
      filePath: initial.workspace.mainFilePath,
      nodeId: 'root.1',
      direction: 'indent'
    })
    expect(readSource()).toBe(nextSource)
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(11)
    expect(harness?.state.selectedSourceRange?.end.offset).toBe(nextSource.length)
    expect(requestDocumentFocus).toHaveBeenCalledOnce()

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
    expect(harness?.state.selectedSourceRange).toEqual(range)
  })

  test('rejects a delayed move plan after canonical source changes', async () => {
    const source = '= One\n\nTwo'
    const initial = createInitialEditorState(source)
    const range = createTestNodeRange(initial, source)
    const deferred = createDeferred<{
      edits: { startOffset: number; endOffset: number; replacement: string }[]
      selectionStartOffset: number
      selectionEndOffset: number
    } | null>()
    await renderHarness(initial, {
      documentTargetForSourceOffset: vi.fn(async () => null),
      prepareDocumentNodeDuplicate: vi.fn(async () => null),
      prepareDocumentNodeHierarchyChange: vi.fn(async () => null),
      prepareDocumentNodeMove: vi.fn(() => deferred.promise),
      prepareSourceCommand: vi.fn(async () => null),
      validateWorkspace: vi.fn(async () => ({ valid: true })),
      renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
    })

    let move: Promise<unknown> | undefined
    act(() => {
      move = harness?.controller.moveNode({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range,
        nodeId: 'root.0',
        targetId: 'root.1',
        position: 'after'
      })
    })
    const snapshot = runtime!.repository.getSnapshot()
    const file = snapshot.files.get(requireMainFile(snapshot))!
    act(() => {
      runtime!.repository.applyWorkspaceTextEdit({
        workspaceId: snapshot.id,
        workspaceRevision: snapshot.revision,
        label: 'Concurrent edit',
        code: 'test.concurrent',
        files: [{
          filePath: requireMainFile(snapshot),
          fileVersion: file.version,
          edits: [{ start: source.length, end: source.length, insert: '!' }]
        }]
      })
    })

    await act(async () => {
      deferred.resolve({
        edits: [{ startOffset: 0, endOffset: source.length, replacement: 'Two\n\n= One' }],
        selectionStartOffset: 5,
        selectionEndOffset: source.length
      })
      await move
    })

    await expect(move).resolves.toEqual({ status: 'stale' })
    expect(readSource()).toBe(`${source}!`)
  })

  test('rejects intents from an older node projection before provider planning', async () => {
    const source = '= One\n\nTwo'
    const initial = createInitialEditorState(source)
    const range = createTestNodeRange(initial, source)
    const api = createApi(null)
    await renderHarness(initial, api)

    await expect(harness?.controller.moveNode({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision + 1,
      range,
      nodeId: 'root.0',
      targetId: 'root.1',
      position: 'after'
    })).resolves.toEqual({ status: 'stale' })
    await expect(harness?.controller.insertNodeBelow({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision + 1,
      range: {
        filePath: initial.workspace.mainFilePath,
        start: {
          path: initial.workspace.mainFilePath,
          line: 0,
          column: 0,
          offset: 0
        },
        end: {
          path: initial.workspace.mainFilePath,
          line: 0,
          column: 5,
          offset: 5
        }
      }
    })).resolves.toEqual({ status: 'stale' })
    await expect(harness?.controller.duplicateNodeBelow({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision + 1,
      range,
      nodeId: 'root.0'
    })).resolves.toEqual({ status: 'stale' })
    expect(api.prepareDocumentNodeDuplicate).not.toHaveBeenCalled()
    expect(api.prepareDocumentNodeMove).not.toHaveBeenCalled()
    expect(api.prepareSourceCommand).not.toHaveBeenCalled()
  })

  test('leaves canonical source and history unchanged when provider move planning fails', async () => {
    const source = '= One\n\nTwo'
    const initial = createInitialEditorState(source)
    const range = createTestNodeRange(initial, source)
    const api = createApi(null)
    api.prepareDocumentNodeMove = vi.fn(async () => {
      throw new Error('provider move unavailable')
    })
    await renderHarness(initial, api)
    const before = runtime!.repository.getSnapshot()
    const beforeFile = before.files.get(requireMainFile(before))!

    await expect(harness?.controller.moveNode({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision,
      range,
      nodeId: 'root.0',
      targetId: 'root.1',
      position: 'after'
    })).resolves.toEqual({
      status: 'failed',
      detail: 'provider move unavailable'
    })

    const after = runtime!.repository.getSnapshot()
    expect(readSource()).toBe(source)
    expect(after.revision).toBe(before.revision)
    expect(after.files.get(requireMainFile(after))?.version).toBe(beforeFile.version)

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })

  test('maps node hover to exact current-render boxes and clears it explicitly', async () => {
    const source = '= One\n\nTwo'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const boxes = [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }]
    const api = createApi(null, boxes)
    await renderHarness(initial, api)

    await act(async () => {
      harness?.controller.previewNode({
        filePath: initial.workspace.mainFilePath,
        start: { path: initial.workspace.mainFilePath, line: 0, column: 0, offset: 0 },
        end: { path: initial.workspace.mainFilePath, line: 0, column: 5, offset: 5 }
      })
      await Promise.resolve()
    })

    expect(harness?.controller.previewBoxes).toEqual(boxes)
    act(() => harness?.controller.previewNode(null))
    expect(harness?.controller.previewBoxes).toEqual([])
    act(() => harness?.controller.previewNode({
      filePath: initial.workspace.mainFilePath,
      start: { path: initial.workspace.mainFilePath, line: 0, column: 0, offset: 0 },
      end: { path: initial.workspace.mainFilePath, line: 0, column: 5, offset: 5 }
    }))
    expect(harness?.controller.previewBoxes).toEqual(boxes)
    act(() => {
      for (let index = 0; index < 100; index += 1) {
        harness?.controller.previewNode(null)
        harness?.controller.previewNode({
          filePath: initial.workspace.mainFilePath,
          start: { path: initial.workspace.mainFilePath, line: 0, column: 0, offset: 0 },
          end: { path: initial.workspace.mainFilePath, line: 0, column: 5, offset: 5 }
        })
      }
    })
    expect(harness?.controller.previewBoxes).toEqual(boxes)
    expect(api.documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(api.renderedSelectionBoxesForSourceRange).toHaveBeenCalledOnce()
  })

  test('invalidates cached node hover boxes when the rendered artifact changes', async () => {
    const source = '= One\n\nTwo'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const range = createTestNodeRange(initial, source)
    const boxes = [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }]
    const api = createApi(null, boxes)
    await renderHarness(initial, api)

    await act(async () => {
      harness?.controller.previewNode(range)
      await Promise.resolve()
    })
    expect(api.documentTargetForSourceOffset).toHaveBeenCalledOnce()

    act(() => harness?.setState((current) => applyRenderedSvgPages(current, [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>next</text></svg>'
    }])))
    await act(async () => {
      harness?.controller.previewNode(range)
      await Promise.resolve()
    })

    expect(api.documentTargetForSourceOffset).toHaveBeenCalledTimes(2)
    expect(api.renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(2)
  })

  test('restores a cached selected node without letting an obsolete hover overwrite it', async () => {
    const source = 'Selected\n\nHovered'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const selectedRange = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 8 }
    })!
    const hoveredRange = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 10, end: source.length }
    })!
    const selectedBoxes = [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }]
    const hoveredTarget = createDeferred<{
      kind: 'visibleStructure'
      range: typeof hoveredRange
    }>()
    const api = createApi(null, selectedBoxes)
    api.documentTargetForSourceOffset = vi.fn((request) => request.offset === 0
      ? Promise.resolve({ kind: 'visibleStructure' as const, range: selectedRange })
      : hoveredTarget.promise)
    await renderHarness(initial, api)

    await act(async () => {
      harness?.controller.previewNode(selectedRange)
      await Promise.resolve()
    })
    expect(harness?.controller.previewBoxes).toEqual(selectedBoxes)

    act(() => {
      harness?.controller.previewNode(hoveredRange)
      harness?.controller.previewNode(null)
      harness?.controller.previewNode(selectedRange)
    })
    expect(harness?.controller.previewBoxes).toEqual(selectedBoxes)

    await act(async () => {
      hoveredTarget.resolve({ kind: 'visibleStructure', range: hoveredRange })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(harness?.controller.previewBoxes).toEqual(selectedBoxes)
    expect(api.documentTargetForSourceOffset).toHaveBeenCalledTimes(2)
    expect(api.renderedSelectionBoxesForSourceRange).toHaveBeenCalledOnce()
  })

  test('coalesces rapid node hover into one active and the latest pending provider request', async () => {
    const source = 'One Two Three'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const ranges = [
      createSourceRangeForSelection({
        source,
        mainFilePath: initial.workspace.mainFilePath,
        selection: { start: 0, end: 3 }
      })!,
      createSourceRangeForSelection({
        source,
        mainFilePath: initial.workspace.mainFilePath,
        selection: { start: 4, end: 7 }
      })!,
      createSourceRangeForSelection({
        source,
        mainFilePath: initial.workspace.mainFilePath,
        selection: { start: 8, end: 13 }
      })!
    ]
    const firstTarget = createDeferred<{ kind: 'visibleStructure'; range: typeof ranges[number] }>()
    const boxes = [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }]
    const api = createApi(null, boxes)
    api.documentTargetForSourceOffset = vi.fn((request) => request.offset === 0
      ? firstTarget.promise
      : Promise.resolve({ kind: 'visibleStructure' as const, range: ranges[2] }))
    await renderHarness(initial, api)

    act(() => {
      harness?.controller.previewNode(ranges[0])
      harness?.controller.previewNode(ranges[1])
      harness?.controller.previewNode(ranges[2])
    })
    expect(api.documentTargetForSourceOffset).toHaveBeenCalledTimes(1)

    await act(async () => {
      firstTarget.resolve({ kind: 'visibleStructure', range: ranges[0] })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(api.documentTargetForSourceOffset).toHaveBeenCalledTimes(2)
    expect(api.documentTargetForSourceOffset).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: ranges[2].start.offset })
    )
    expect(api.renderedSelectionBoxesForSourceRange).toHaveBeenCalledTimes(1)
    expect(harness?.controller.previewBoxes).toEqual(boxes)
  })

  test('opens an exact node range in Lens only after resolving a real rendered anchor', async () => {
    const source = '= One\n\nTwo'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const range = createTestNodeRange(initial, source)
    const boxes = [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }]
    const openSourceLensDraft = vi.fn()
    const api = createApi(null, boxes)
    await renderHarness(initial, api, { openSourceLensDraft })

    let outcome
    await act(async () => {
      outcome = await harness?.controller.openNodeInLens({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range
      })
    })
    expect(outcome).toEqual({ status: 'opened' })

    expect(openSourceLensDraft).toHaveBeenCalledWith({
      range,
      value: '= One',
      originalValue: '= One',
      anchorBoxes: boxes,
      sourceRevision: initial.workspace.sourceRevision,
      languageVersion: 1
    })
    expect(harness?.state.selectedSourceRange).toEqual(range)
    expect(harness?.state.selectedRenderedSelectionBoxes).toEqual(boxes)
  })

  test('does not present provenance boxes as geometry for an invisible node', async () => {
    const source = 'Before\n\n#let answer = 42\n\nAfter'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const start = source.indexOf('#let')
    const range = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start, end: start + '#let answer = 42'.length }
    })!
    const api = createApi(null, [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }])
    api.documentTargetForSourceOffset = vi.fn(async () => ({
      kind: 'invisibleSource' as const,
      range
    }))
    const openSourceLensDraft = vi.fn()
    await renderHarness(initial, api, { openSourceLensDraft })

    await act(async () => {
      harness?.controller.previewNode(range)
      await Promise.resolve()
    })

    expect(harness?.controller.previewBoxes).toEqual([])
    expect(api.renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
    await expect(harness?.controller.openNodeInLens({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision,
      range
    })).resolves.toEqual({ status: 'unavailable' })
    expect(openSourceLensDraft).not.toHaveBeenCalled()
    expect(api.renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
  })

  test('inserts a real paragraph below a node and opens Quick Insert after remapping', async () => {
    const source = 'Alpha\n\nBeta'
    const initial = createInitialEditorState(source)
    const requestDocumentFocus = vi.fn()
    const requestQuickInsert = vi.fn()
    const api = createApi(null, [], {
      edits: [{ startOffset: 7, endOffset: 7, replacement: '\n\n' }],
      selectionStartOffset: 7,
      selectionEndOffset: 7
    })
    await renderHarness(initial, api, { requestDocumentFocus, requestQuickInsert })

    await act(async () => {
      await harness?.controller.insertNodeBelow({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range: {
          filePath: initial.workspace.mainFilePath,
          start: {
            path: initial.workspace.mainFilePath,
            line: 0,
            column: 0,
            offset: 0
          },
          end: {
            path: initial.workspace.mainFilePath,
            line: 0,
            column: 5,
            offset: 5
          }
        }
      })
    })

    expect(readSource()).toBe('Alpha\n\n\n\nBeta')
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(7)
    expect(harness?.state.documentAnchor).not.toBeNull()
    expect(requestDocumentFocus).toHaveBeenCalledOnce()
    expect(requestQuickInsert).not.toHaveBeenCalled()

    act(() => harness?.setState((state) => ({
      ...state,
      selectedRenderedPositions: [{
        pageIndex: 0,
        x: 10,
        y: 20,
        height: 10,
        kind: 'text'
      }]
    })))
    expect(requestQuickInsert).toHaveBeenCalledWith('blank-line')

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })
})

async function renderHarness(
  initialState: EditorState,
  api: Pick<
    TylinaApi['documentIntelligence'],
    | 'prepareDocumentNodeMove'
    | 'prepareDocumentNodeHierarchyChange'
    | 'prepareDocumentNodeDuplicate'
    | 'prepareSourceCommand'
    | 'documentTargetForSourceOffset'
    | 'renderedSelectionBoxesForSourceRange'
    | 'validateWorkspace'
  >,
  callbacks: {
    requestDocumentFocus?: () => void
    requestQuickInsert?: Parameters<typeof useDocumentNodesController>[0]['requestQuickInsert']
    openSourceLensDraft?: Parameters<typeof useDocumentNodesController>[0]['openSourceLensDraft']
  } = {}
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    useEffect(() => {
      runtime!.setChangeHandler((change) => {
        setState((current) => projectWorkspaceSourceChange(current, change))
      })
      return () => runtime?.setChangeHandler(null)
    }, [])
    const controller = useDocumentNodesController({
      api,
      hasActiveSourceLens: () => false,
      editorState: state,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      requestDocumentFocus: callbacks.requestDocumentFocus ?? (() => undefined),
      requestQuickInsert: callbacks.requestQuickInsert ?? (() => undefined),
      openSourceLensDraft: callbacks.openSourceLensDraft ?? (() => undefined)
    })
    harness = { controller, state, setState }
    return null
  }

  await act(async () => root?.render(<Harness />))
}

function createApi(
  plan: Awaited<ReturnType<TylinaApi['documentIntelligence']['prepareDocumentNodeMove']>>,
  boxes: Awaited<
    ReturnType<TylinaApi['documentIntelligence']['renderedSelectionBoxesForSourceRange']>
  > = [],
  sourceCommandPlan: Awaited<
    ReturnType<TylinaApi['documentIntelligence']['prepareSourceCommand']>
  > = null,
  duplicatePlan: Awaited<
    ReturnType<TylinaApi['documentIntelligence']['prepareDocumentNodeDuplicate']>
  > = null
): Pick<
  TylinaApi['documentIntelligence'],
  | 'prepareDocumentNodeMove'
  | 'prepareDocumentNodeHierarchyChange'
  | 'prepareDocumentNodeDuplicate'
  | 'prepareSourceCommand'
  | 'documentTargetForSourceOffset'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
> {
  return {
    documentTargetForSourceOffset: vi.fn(async (request) => {
      const source = request.workspace.files[request.filePath]?.contents
      if (source === undefined) return null
      const range = createSourceRangeForSelection({
        source,
        mainFilePath: request.filePath,
        selection: {
          start: request.context?.selectedStartOffset ?? request.offset,
          end: request.context?.selectedEndOffset ?? request.offset
        }
      })
      return range ? { kind: 'visibleStructure' as const, range } : null
    }),
    prepareDocumentNodeMove: vi.fn(async () => plan),
    prepareDocumentNodeHierarchyChange: vi.fn(async () => sourceCommandPlan),
    prepareDocumentNodeDuplicate: vi.fn(async () => duplicatePlan),
    prepareSourceCommand: vi.fn(async () => sourceCommandPlan),
    validateWorkspace: vi.fn(async () => ({ valid: true })),
    renderedSelectionBoxesForSourceRange: vi.fn(async () => boxes)
  }
}

function readSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(requireMainFile(snapshot))?.text.getText()
}
