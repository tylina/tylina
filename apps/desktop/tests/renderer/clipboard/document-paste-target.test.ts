// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createEditorClipboardController } from '../../../../../packages/editor/src/clipboard/controller'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  captureMarkdownPasteTarget,
  currentDocumentPasteTarget,
  disposeMarkdownPasteTarget
} from '../../../../../packages/editor/src/clipboard/document-paste-target'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { projectWorkspaceSourceChange } from '../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import { readWorkspaceMainSource } from '../../../../../packages/editor/src/editor/workspace-source'
import { createDeferred } from '../test-support/deferred'
import {
  contentPastePlan,
  createClipboardEvent,
  pasteProvider
} from './controller-test-utils'

const runtimes: EditorSourceRuntime[] = []

afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
})

describe('tracked Document paste target', () => {
  test('keeps a pending paste before text accepted at the same caret', () => {
    const harness = createHarness('Before', {
      start: 'Before'.length,
      end: 'Before'.length
    })
    const target = captureTarget(harness)

    expect(harness.commands.insertText('x')?.status).toBe('applied')
    harness.flush()

    const current = currentDocumentPasteTarget(target, harness.getState())
    expect(current).toMatchObject({
      start: 'Before'.length,
      end: 'Before'.length,
      expectedSource: 'Beforex',
      expectedRevision: 1
    })
    expect(harness.commands.pasteAtTrackedRange({
      text: '*paste*',
      filePath: current!.filePath,
      start: current!.start,
      end: current!.end,
      expectedSource: current!.expectedSource,
      expectedRevision: current!.expectedRevision
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('Before*paste*x')
    expect(state.selectedSourceRange?.start.offset).toBe('Before*paste*x'.length)
    expect(state.selectedSourceRange?.end.offset).toBe('Before*paste*x'.length)
    disposeMarkdownPasteTarget(target)
  })

  test('collapses a replaced selection before the subsequently typed text', () => {
    const harness = createHarness('Before After', {
      start: 'Before '.length,
      end: 'Before After'.length
    })
    const target = captureTarget(harness)

    expect(harness.commands.insertText('x')?.status).toBe('applied')
    harness.flush()

    expect(currentDocumentPasteTarget(target, harness.getState())).toMatchObject({
      start: 'Before '.length,
      end: 'Before '.length,
      expectedSource: 'Before x'
    })
    disposeMarkdownPasteTarget(target)
  })

  test('replans delayed smart paste without delaying or overwriting later typing', async () => {
    const harness = createHarness('Before', {
      start: 'Before'.length,
      end: 'Before'.length
    })
    const firstPlan = createDeferred<ReturnType<typeof contentPastePlan>>()
    const plan = contentPastePlan({ text: 'paste' })
    const prepareContentPaste = vi.fn()
      .mockImplementationOnce(() => firstPlan.promise)
      .mockResolvedValue(plan)
    const controller = createEditorClipboardController({
      editorState: harness.getState,
      sourceCommands: harness.commands,
      sourceRepository: () => harness.runtime.repository,
      hasActiveSourceLens: () => false,
      documentIntelligence: pasteProvider({
        prepareContentPaste,
        prepareMarkdownPaste: vi.fn().mockResolvedValue({
          source: 'paste',
          importedMath: { inline: false, display: false }
        })
      })
    })
    const event = createClipboardEvent('documentSurface', new Map([
      ['text/plain', 'paste']
    ]))

    expect(controller.handlePasteCapture(event)).toBe(true)
    await vi.waitFor(() => expect(prepareContentPaste).toHaveBeenCalledOnce())

    expect(harness.commands.insertText('x')?.status).toBe('applied')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Beforex')
    firstPlan.resolve(plan)

    await vi.waitFor(() => {
      expect(readWorkspaceMainSource(harness.flush().workspace))
        .toBe('Beforepastex')
    })
    expect(prepareContentPaste).toHaveBeenCalledTimes(2)
    expect(prepareContentPaste).toHaveBeenLastCalledWith(expect.objectContaining({
      startOffset: 'Before'.length,
      endOffset: 'Before'.length,
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({
            contents: 'Beforex'
          })
        })
      })
    }))
    expect(harness.getState().selectedSourceRange?.start.offset)
      .toBe('Beforepastex'.length)
    expect(harness.getState().selectedSourceRange?.end.offset)
      .toBe('Beforepastex'.length)

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Beforex')
    expect(harness.getState().selectedSourceRange?.start.offset).toBe('Beforex'.length)
    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Before')
    expect(harness.getState().selectedSourceRange?.start.offset).toBe('Before'.length)
  })
})

function createHarness(
  source: string,
  selection: { start: number; end: number }
) {
  const initial = createInitialEditorState(source)
  let state = applySelectedSourceRange(initial, createSourceRangeForSelection({
    source,
    mainFilePath: initial.workspace.mainFilePath,
    selection
  }))
  const queuedUpdates: Array<(state: EditorState) => EditorState> = []
  const runtime = new EditorSourceRuntime({
    workspace: state.workspace,
    onChange(change) {
      queuedUpdates.push((current) => projectWorkspaceSourceChange(current, change))
    }
  })
  runtimes.push(runtime)
  const commands = new DocumentSourceCommands({
    repository: () => runtime.repository,
    getState: () => state,
    setState(update) {
      queuedUpdates.push(update)
    }
  })
  return {
    commands,
    runtime,
    flush() {
      for (const update of queuedUpdates.splice(0)) state = update(state)
      return state
    },
    getState() {
      return state
    }
  }
}

function captureTarget(
  harness: ReturnType<typeof createHarness>
) {
  const state = harness.getState()
  const target = captureMarkdownPasteTarget({
    surface: 'document',
    state,
    getState: harness.getState,
    sourceLensLanguageContext: null,
    repository: harness.runtime.repository
  })
  if (!target || target.surface !== 'document') {
    throw new Error('Expected a tracked Document paste target')
  }
  return target
}
