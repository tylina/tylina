// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  applyRenderedSvgPages,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createDocumentTargetMoveIntent,
  createInitialEditorState,
  createSelectedWorkspaceSourceText,
  markEditorCompileFailed,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { MonacoWorkspaceSourceRepository } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import { createCodeTriggerSourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import {
  useSourceLensController,
  type SourceLensController,
  type SourceLensExitTargetResolver
} from '../../../../../packages/editor/src/source-lens/use-source-lens-controller'

import { createSourceRangeForOffsets } from './model/helpers'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const pages = [{
  pageIndex: 0,
  pageSize: { width: 595, height: 842 },
  svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
}]

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let repository: MonacoWorkspaceSourceRepository | null = null
let harness: SourceLensHarnessApi | null = null
let exitResolver: SourceLensExitTargetResolver | null = null
let insertDocumentLineBelow = vi.fn()
let openDocumentPreambleForSourceEdit = vi.fn(() => false)
let prepareSourceEdit = vi.fn(async (request: { replacement: string }) => ({
  replacement: request.replacement
}))

beforeAll(() => {
  initializeTylinaMonacoServices()
})

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  repository?.dispose()
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
  root = null
  container = null
  repository = null
  harness = null
  exitResolver = null
  insertDocumentLineBelow = vi.fn()
  openDocumentPreambleForSourceEdit = vi.fn(() => false)
  prepareSourceEdit = vi.fn(async (request: { replacement: string }) => ({
    replacement: request.replacement
  }))
})

describe('source lens controller finish lifecycle', () => {
  test('previews and commits an inline function argument while preserving its owner selection', async () => {
    const source = '#stack(dir: ltr, spacing: 0.5em)[One]'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const ownerRange = createSourceRangeForOffsets(rendered, 0, source.length)
    const valueStart = source.indexOf('ltr')
    const initialState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, ownerRange),
      [{ pageIndex: 0, x: 72, y: 100, width: 180, height: 16 }]
    )
    const draft: SourceLensDraft = {
      range: createSourceRangeForOffsets(rendered, valueStart, valueStart + 3),
      ownerRange,
      value: 'ltr',
      originalValue: 'ltr',
      anchorBoxes: initialState.selectedRenderedSelectionBoxes,
      sourceRevision: initialState.workspace.sourceRevision,
      presentation: 'inline-function-argument'
    }
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
      harness?.controller.handleChangeSourceLensDraft('rtl')
      await Promise.resolve()
    })

    expect(harness?.editorState.sourceLensPreview?.draftSource).toBe(
      '#stack(dir: rtl, spacing: 0.5em)[One]'
    )
    expect(harness?.editorState.selectedSourceRange).toEqual(ownerRange)
    expect(harness?.editorState.selectedRenderedSelectionBoxes).toEqual(
      initialState.selectedRenderedSelectionBoxes
    )

    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })
    await act(async () => {
      harness?.controller.requestSourceLensFinish()
    })

    expect(readRepositorySource()).toBe('#stack(dir: rtl, spacing: 0.5em)[One]')
    expect(harness?.editorState.selectedSourceRange).toEqual(ownerRange)
    expect(harness?.editorState.selectedRenderedSelectionBoxes).toEqual(
      initialState.selectedRenderedSelectionBoxes
    )
    expect(harness?.controller.sourceLensDraft).toBeNull()
  })

  test('commits a whole-call argument insertion only after its exact draft compiles', async () => {
    const source = '#stack(dir: ltr)[One]'
    const nextSource = '#stack(dir: ltr, spacing: 1em)[One]'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const ownerRange = createSourceRangeForOffsets(rendered, 0, source.length)
    const initialState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, ownerRange),
      [{ pageIndex: 0, x: 72, y: 100, width: 180, height: 16 }]
    )
    const draft = createWholeCallArgumentInsertionDraft(
      initialState,
      source,
      nextSource
    )
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
      harness?.controller.requestSourceLensFinish()
    })

    expect(readRepositorySource()).toBe(source)
    expect(harness?.editorState.sourceLensPreview?.draftSource).toBe(nextSource)
    expect(harness?.controller.sourceLensPendingFinish).toBe(true)
    expect(harness?.editorState.selectedRenderedSelectionBoxes).toEqual(
      initialState.selectedRenderedSelectionBoxes
    )

    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })

    expect(readRepositorySource()).toBe(nextSource)
    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(harness?.editorState.sourceLensPreview).toBeNull()
    expect(harness?.editorState.selectedSourceRange?.start.offset).toBe(0)
    expect(harness?.editorState.selectedSourceRange?.end.offset).toBe(nextSource.length)
    expect(harness?.editorState.selectedRenderedSelectionBoxes).toEqual(
      initialState.selectedRenderedSelectionBoxes
    )
  })

  test('restores a whole-call argument insertion when its exact draft fails', async () => {
    const source = '#stack(dir: ltr)[One]'
    const nextSource = '#stack(dir: ltr, spacing: invalid +)[One]'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const ownerRange = createSourceRangeForOffsets(rendered, 0, source.length)
    const initialState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, ownerRange),
      [{ pageIndex: 0, x: 72, y: 100, width: 180, height: 16 }]
    )
    const draft = createWholeCallArgumentInsertionDraft(
      initialState,
      source,
      nextSource
    )
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
      harness?.controller.requestSourceLensFinish()
    })
    expect(readRepositorySource()).toBe(source)
    expect(harness?.editorState.sourceLensPreview?.draftSource).toBe(nextSource)

    await act(async () => {
      harness?.setEditorState((state) =>
        markEditorCompileFailed(state, 'failed to compile inserted argument')
      )
    })

    expect(readRepositorySource()).toBe(source)
    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(harness?.editorState.sourceLensPreview).toBeNull()
    expect(harness?.editorState.selectedSourceRange).toEqual(ownerRange)
    expect(harness?.editorState.selectedRenderedSelectionBoxes).toEqual(
      initialState.selectedRenderedSelectionBoxes
    )
  })

  test('uses one provider edit plan for an adjacent-markup preview and commit', async () => {
    const source = 'A中文\n'
    const initialState = createCodeCaretState(source, 1)
    const draft = createCodeTriggerSourceLensDraft(initialState)
    expect(draft).not.toBeNull()
    prepareSourceEdit = vi.fn(async (request: { replacement: string }) => ({
      replacement: `${request.replacement} `,
      trailingSeparator: ' '
    }))
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft as SourceLensDraft)
      harness?.controller.handleChangeSourceLensDraft('#val')
      await Promise.resolve()
    })

    expect(prepareSourceEdit).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initialState.workspace.mainFilePath,
      startOffset: 1,
      endOffset: 1,
      replacement: '#val'
    }))
    expect(harness?.controller.sourceLensDraft?.sourceEditPlan).toEqual({
      replacement: '#val ',
      trailingSeparator: ' '
    })
    expect(harness?.editorState.sourceLensPreview?.draftSource).toBe('A#val 中文\n')

    await act(async () => {
      harness?.controller.requestSourceLensFinish()
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })

    expect(readRepositorySource()).toBe('A#val 中文\n')
  })

  test('keeps the Lens open without an unplanned preview and retries a failed plan', async () => {
    const source = 'A中文\n'
    const initialState = createCodeCaretState(source, 1)
    const draft = createCodeTriggerSourceLensDraft(initialState)
    expect(draft).not.toBeNull()
    prepareSourceEdit = vi.fn()
      .mockRejectedValueOnce(new Error('provider unavailable'))
      .mockResolvedValueOnce({ replacement: '#val ' })
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft as SourceLensDraft)
      harness?.controller.handleChangeSourceLensDraft('#val')
      await Promise.resolve()
    })

    expect(harness?.controller.sourceLensDraft?.planningFailure).toBe(true)
    expect(harness?.controller.sourceLensPendingFinish).toBe(false)
    expect(harness?.editorState.sourceLensPreview).toBeNull()
    expect(readRepositorySource()).toBe(source)

    await act(async () => {
      harness?.controller.requestSourceLensFinish()
      await Promise.resolve()
    })

    expect(prepareSourceEdit).toHaveBeenCalledTimes(2)
    expect(harness?.controller.sourceLensDraft?.planningFailure).toBeUndefined()
    expect(harness?.controller.sourceLensPendingFinish).toBe(true)
    expect(harness?.editorState.sourceLensPreview?.draftSource).toBe('A#val 中文\n')
    expect(readRepositorySource()).toBe(source)

    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })

    expect(readRepositorySource()).toBe('A#val 中文\n')
    expect(harness?.controller.sourceLensDraft).toBeNull()
  })

  test('uses the provider replacement range for both Lens preview and commit', async () => {
    const source = '=Title\n'
    const initialState = createCodeCaretState(source, 1)
    const draft = createCodeTriggerSourceLensDraft(initialState)
    expect(draft).not.toBeNull()
    prepareSourceEdit = vi.fn(async () => ({
      replacement: '== ',
      replaceStartOffset: 0,
      replaceEndOffset: 1
    }))
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft as SourceLensDraft)
      harness?.controller.handleChangeSourceLensDraft('=')
      await Promise.resolve()
    })

    expect(harness?.editorState.sourceLensPreview?.sourceRange.start.offset).toBe(1)
    expect(harness?.editorState.sourceLensPreview?.editRange).toEqual(
      createSourceRangeForOffsets(initialState, 0, 1)
    )
    expect(harness?.editorState.sourceLensPreview?.draftSource).toBe('== Title\n')

    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
      harness?.controller.requestSourceLensFinish()
    })

    expect(readRepositorySource()).toBe('== Title\n')
    expect(harness?.editorState.selectedSourceRange?.start.offset).toBe(3)
  })

  test('records canonical selections for Source Lens undo and redo', async () => {
    const source = 'A中文\n'
    const initialState = createCodeCaretState(source, 1)
    const draft = createCodeTriggerSourceLensDraft(initialState)
    expect(draft).not.toBeNull()
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft as SourceLensDraft)
      harness?.controller.handleChangeSourceLensDraft('#[]')
      await Promise.resolve()
    })
    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })
    await act(async () => {
      harness?.controller.requestSourceLensFinish()
    })

    const currentRepository = requireRepository()
    const filePath = requireMainFile(currentRepository.getSnapshot())
    const changes:
      import('../../../../../packages/editor/src/editor/source-repository').WorkspaceSourceChange[] = []
    currentRepository.subscribe((change) => changes.push(change))

    await currentRepository.undo(filePath)
    expect(changes.at(-1)?.files[0]?.resultingSelections).toEqual([
      { anchor: 1, head: 1 }
    ])

    await currentRepository.redo(filePath)
    expect(changes.at(-1)?.files[0]?.resultingSelections).toEqual([
      { anchor: 4, head: 4 }
    ])
  })

  test('waits for the exact pending draft and commits it after a successful compile', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
    })
    await act(async () => {
      harness?.controller.handleChangeSourceLensDraft('$x + y$')
      harness?.controller.requestSourceLensFinish()
    })

    expect(harness?.controller.sourceLensDraft?.value).toBe('$x + y$')
    expect(readRepositorySource()).toBe(source)

    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(readRepositorySource()).toBe('Alpha $x + y$ Beta\n')
  })

  test('commits a successfully compiled empty draft when finishing through the left boundary', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    const resolveExit = vi.fn<SourceLensExitTargetResolver>()
    exitResolver = resolveExit
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
      harness?.controller.handleChangeSourceLensDraft('')
      await Promise.resolve()
    })
    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })
    await act(async () => {
      harness?.controller.requestSourceLensFinish('left')
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(readRepositorySource()).toBe('Alpha  Beta\n')
    expect(resolveExit).toHaveBeenCalledWith(
      'left',
      'character',
      expect.any(Function)
    )
  })

  test('cancels a pending finish after the exact draft compile fails', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
    })
    await act(async () => {
      harness?.controller.handleChangeSourceLensDraft('$x +$')
      harness?.controller.requestSourceLensFinish()
    })
    await act(async () => {
      harness?.setEditorState((state) =>
        markEditorCompileFailed(state, 'failed to compile draft')
      )
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(readRepositorySource()).toBe(source)
    expect(harness?.editorState.sourceLensPreview).toBeNull()
  })

  test('coalesces repeated boundary finishes while planning and preserves the exit direction', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    const resolveExit = vi.fn<SourceLensExitTargetResolver>()
    exitResolver = resolveExit
    let resolveFirstPlan: ((plan: { replacement: string }) => void) | null = null
    prepareSourceEdit = vi.fn((request: { replacement: string }) => {
      if (resolveFirstPlan) {
        return Promise.resolve({ replacement: request.replacement })
      }
      return new Promise<{ replacement: string }>((resolve) => {
        resolveFirstPlan = resolve
      })
    })
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
      harness?.controller.handleChangeSourceLensDraft('')
    })
    await act(async () => {
      harness?.controller.requestSourceLensFinish('left')
      harness?.controller.requestSourceLensFinish('left')
      harness?.controller.requestSourceLensFinish('left')
    })

    expect(prepareSourceEdit).toHaveBeenCalledOnce()

    await act(async () => {
      resolveFirstPlan?.({ replacement: '' })
      await Promise.resolve()
    })
    await act(async () => {
      harness?.setEditorState((state) => applyRenderedSvgPages(state, pages))
    })

    expect(prepareSourceEdit).toHaveBeenCalledOnce()
    expect(readRepositorySource()).toBe('Alpha  Beta\n')
    expect(resolveExit).toHaveBeenCalledWith(
      'left',
      'character',
      expect.any(Function)
    )
  })

  test('dismisses a pending finish and ignores its late provider result', async () => {
    const source = 'Alpha $x$ Beta\n'
    const initialState = createLensState(source)
    const draft = createMathDraft(initialState, source)
    let resolvePlan: ((plan: { replacement: string }) => void) | null = null
    prepareSourceEdit = vi.fn(() =>
      new Promise<{ replacement: string }>((resolve) => {
        resolvePlan = resolve
      })
    )
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft)
      harness?.controller.handleChangeSourceLensDraft('')
      harness?.controller.requestSourceLensFinish('left')
    })

    expect(harness?.controller.sourceLensPendingFinish).toBe(true)

    await act(async () => {
      harness?.controller.handleDismissSourceLens()
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(harness?.controller.sourceLensPendingFinish).toBe(false)

    await act(async () => {
      resolvePlan?.({ replacement: '' })
      await Promise.resolve()
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(harness?.editorState.sourceLensPreview).toBeNull()
    expect(readRepositorySource()).toBe(source)
  })

  test.each([
    ['Escape', (controller: SourceLensController) => controller.handleCancelSourceLens()],
    ['Enter', (controller: SourceLensController) => controller.requestSourceLensFinish()]
  ])('%s leaves an unchanged invisible-source lens toward the right', async (_, finish) => {
    const source = 'Alpha\n#set text(size: 12pt)\nBeta\n'
    const initialState = createInvisibleTargetState(
      source,
      source.indexOf('#set'),
      source.indexOf('\nBeta')
    )
    const resolveExit = vi.fn<SourceLensExitTargetResolver>()
    exitResolver = resolveExit
    await renderHarness(initialState)

    expect(harness?.controller.sourceLensDraft?.triggerKind).toBe('invisible-source')

    await act(async () => {
      if (harness) {
        finish(harness.controller)
      }
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(resolveExit).toHaveBeenCalledWith(
      'right',
      'character',
      expect.any(Function)
    )
    expect(insertDocumentLineBelow).not.toHaveBeenCalled()
  })

  test('creates a line below when Escape leaves an invisible-source lens at source end', async () => {
    const source = 'Alpha\n#set text(size: 12pt)'
    const start = source.indexOf('#set')
    const initialState = createInvisibleTargetState(source, start, source.length)
    const resolveExit = vi.fn<SourceLensExitTargetResolver>()
    exitResolver = resolveExit
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.handleCancelSourceLens()
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(insertDocumentLineBelow).toHaveBeenCalledTimes(1)
    expect(resolveExit).not.toHaveBeenCalled()
  })

  test('opens a provider-coarse Lens again after the previous exit settles', async () => {
    const source = 'A <coarse> B\n'
    const start = source.indexOf('<coarse>')
    let settleExit: (() => void) | undefined
    const initialState = createProviderCoarseTargetState(
      source,
      start,
      start + '<coarse>'.length
    )
    const resolveExit = vi.fn<SourceLensExitTargetResolver>(
      (_direction, _granularity, onSettled) => {
        settleExit = onSettled
      }
    )
    exitResolver = resolveExit
    await renderHarness(initialState)

    expect(harness?.controller.sourceLensDraft?.triggerKind).toBe('provider-coarse')

    await act(async () => {
      harness?.controller.handleCancelSourceLens()
      await Promise.resolve()
    })
    expect(resolveExit).toHaveBeenCalledTimes(1)
    const repeatedTarget = {
      kind: 'providerCoarse' as const,
      range: initialState.documentProviderCoarseTarget!.range
    }
    expect(harness?.controller.handleDocumentFeedbackTarget(
      harness.editorState,
      repeatedTarget
    )).toBe(true)
    expect(harness?.controller.handleDocumentFeedbackTarget(
      harness.editorState,
      repeatedTarget
    )).toBe(true)
    expect(resolveExit).toHaveBeenCalledTimes(1)

    await act(async () => settleExit?.())

    await act(async () => {
      harness?.setEditorState(initialState)
      await Promise.resolve()
    })

    expect(harness?.controller.sourceLensDraft?.triggerKind).toBe('provider-coarse')
    expect(resolveExit).toHaveBeenCalledTimes(1)
  })

  test('redirects an automatic Prefix-owned document target away from Lens', async () => {
    const source = '#set text(size: 12pt)\n\nBody\n'
    const end = source.indexOf('\n\n')
    const initialState = createInvisibleTargetState(source, 0, end)
    openDocumentPreambleForSourceEdit = vi.fn(() => true)

    await renderHarness(initialState)

    expect(openDocumentPreambleForSourceEdit).toHaveBeenCalledWith(
      { range: createSourceRangeForOffsets(initialState, 0, end) }
    )
    expect(harness?.controller.sourceLensDraft).toBeNull()
  })

  test('redirects Enter on a Prefix-owned structure selection away from Lens', async () => {
    const source = '#show: template.with(title: [Title])\n\nBody\n'
    const start = source.indexOf('[Title]')
    const end = start + '[Title]'.length
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const selectedRange = createSourceRangeForOffsets(rendered, start, end)
    const initialState = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, selectedRange),
      [{ pageIndex: 0, x: 72, y: 100, width: 48, height: 16 }]
    )
    openDocumentPreambleForSourceEdit = vi.fn(() => true)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.handleOpenSourceLens()
    })

    expect(openDocumentPreambleForSourceEdit).toHaveBeenCalledWith({ range: selectedRange })
    expect(harness?.controller.sourceLensDraft).toBeNull()
  })

  test('redirects an empty-document code trigger with its typed text and caret', async () => {
    const initialState = createCodeCaretState('', 0)
    const draft = createCodeTriggerSourceLensDraft(initialState)
    expect(draft).not.toBeNull()
    openDocumentPreambleForSourceEdit = vi.fn(() => true)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.openSourceLensDraft(draft as SourceLensDraft)
    })

    expect(openDocumentPreambleForSourceEdit).toHaveBeenCalledWith({
      range: createSourceRangeForOffsets(initialState, 0),
      initialEdit: {
        replacement: '#',
        selection: { start: 1, end: 1 }
      }
    })
    expect(harness?.controller.sourceLensDraft).toBeNull()
  })

  test('opens a requested semantic selection only after its rendered geometry is ready', async () => {
    const source = '#rect[Text]'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const range = createSourceRangeForOffsets(rendered, 0, source.length)
    const initialState = applySelectedSourceRange(rendered, range)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.requestDocumentSelectionActivation(range)
    })
    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(harness?.controller.documentSelectionActivationRequestRef.current).toEqual({
      range,
      sourceRevision: initialState.workspace.sourceRevision
    })

    await act(async () => {
      harness?.setEditorState((state) =>
        applySelectedRenderedSelectionBoxes(state, [
          { pageIndex: 0, x: 72, y: 100, width: 120, height: 24 }
        ])
      )
    })

    expect(harness?.controller.sourceLensDraft).toEqual(expect.objectContaining({
      range,
      value: source,
      originalValue: source
    }))
    expect(harness?.controller.documentSelectionActivationRequestRef.current).toBeNull()
  })

  test('retains activation requested in the same turn as its semantic selection', async () => {
    const source = '#rect[Text]'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const range = createSourceRangeForOffsets(rendered, 0, source.length)
    await renderHarness(rendered)

    await act(async () => {
      harness?.controller.requestDocumentSelectionActivation(range)
      harness?.setEditorState((state) => applySelectedSourceRange(state, range))
    })
    await act(async () => {
      harness?.setEditorState((state) =>
        applySelectedRenderedSelectionBoxes(state, [
          { pageIndex: 0, x: 72, y: 100, width: 120, height: 24 }
        ])
      )
    })

    expect(harness?.controller.sourceLensDraft).toEqual(expect.objectContaining({
      range,
      value: source,
      originalValue: source
    }))
  })

  test('cancels requested activation when the semantic selection moves away', async () => {
    const source = '#rect[Text] after'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const range = createSourceRangeForOffsets(rendered, 0, '#rect[Text]'.length)
    const initialState = applySelectedSourceRange(rendered, range)
    await renderHarness(initialState)

    await act(async () => {
      harness?.controller.requestDocumentSelectionActivation(range)
      harness?.setEditorState((state) =>
        applySelectedSourceRange(
          state,
          createSourceRangeForOffsets(state, source.length, source.length)
        )
      )
    })
    await act(async () => {
      harness?.setEditorState((state) =>
        applySelectedSourceRange(state, range)
      )
      harness?.setEditorState((state) =>
        applySelectedRenderedSelectionBoxes(state, [
          { pageIndex: 0, x: 72, y: 100, width: 120, height: 24 }
        ])
      )
    })

    expect(harness?.controller.sourceLensDraft).toBeNull()
  })

  test('transfers fast text into an anchored Lens that is still mapping', async () => {
    const source = 'Alpha'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const range = createSourceRangeForOffsets(rendered, source.length)
    await renderHarness(applySelectedSourceRange(rendered, range))
    const queuedAction = vi.fn()

    await act(async () => {
      expect(harness?.controller.openPendingAnchoredSourceLensTrigger('#')).toBe(true)
      expect(harness?.controller.insertQueuedSourceLensText('val')).toBe(true)
      expect(harness?.controller.queuePendingSourceLensAction(queuedAction)).toBe(true)
      expect(harness?.controller.handlePendingSourceLensKey({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false
      }, 'mac')).toBe('prevent-default')
    })

    expect(
      harness?.controller.pendingAnchoredSourceLensTriggerRef.current?.input.value
    ).toBe('#val')
    expect(readRepositorySource()).toBe(source)
    expect(queuedAction).not.toHaveBeenCalled()

    await act(async () => {
      harness?.setEditorState((state) => applySelectedRenderedPositions(state, [{
        pageIndex: 0,
        x: 120,
        y: 100,
        height: 16,
        kind: 'text'
      }]))
    })
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(harness?.controller.sourceLensDraft).toMatchObject({
      value: '#val',
      originalValue: '',
      initialSelection: { start: 4, end: 4 },
      initialHistoryValue: '#',
      triggerKind: 'code'
    })
    expect(harness?.controller.sourceLensPendingFinish).toBe(true)
    expect(queuedAction).toHaveBeenCalledOnce()
    expect(readRepositorySource()).toBe(source)
  })

  test('discards queued Lens actions when pending activation is cancelled', async () => {
    const source = 'Alpha'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const range = createSourceRangeForOffsets(rendered, source.length)
    const queuedAction = vi.fn()
    await renderHarness(applySelectedSourceRange(rendered, range))

    await act(async () => {
      expect(harness?.controller.openPendingAnchoredSourceLensTrigger('#')).toBe(true)
      expect(harness?.controller.queuePendingSourceLensAction(queuedAction)).toBe(true)
      harness?.controller.handleCancelSourceLens()
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(queuedAction).not.toHaveBeenCalled()
    expect(harness?.controller.pendingAnchoredSourceLensTriggerRef.current).toBeNull()
    expect(harness?.controller.sourceLensDraft).toBeNull()
    expect(readRepositorySource()).toBe(source)
  })
})

interface SourceLensHarnessApi {
  controller: SourceLensController
  editorState: EditorState
  setEditorState: React.Dispatch<React.SetStateAction<EditorState>>
}

function SourceLensHarness({ initialState }: { initialState: EditorState }): null {
  const [editorState, setEditorState] = useState(initialState)
  const editorStateRef = useRef(editorState)
  const exitResolverRef = useRef<SourceLensExitTargetResolver | null>(exitResolver)
  const preambleSourceEditResolverRef = useRef(openDocumentPreambleForSourceEdit)
  editorStateRef.current = editorState
  const controller = useSourceLensController({
    editorState,
    editorStateRef,
    setEditorState,
    isDocumentEditingSurfaceActive: true,
    selectedWorkspaceSourceText: createSelectedWorkspaceSourceText({
      workspace: editorState.workspace,
      selectedSourceRange: editorState.selectedSourceRange
    }),
    resolveDocumentTargetMoveRef: exitResolverRef,
    documentTargetSourceSurfaceResolverRef: preambleSourceEditResolverRef,
    insertDocumentText: () => undefined,
    insertDocumentLineBelow,
    sourceRepository: () => requireRepository(),
    documentIntelligence: {
      prepareSourceEdit: (request) => prepareSourceEdit(request)
    }
  })
  harness = { controller, editorState, setEditorState }
  return null
}

async function renderHarness(initialState: EditorState): Promise<void> {
  repository = new MonacoWorkspaceSourceRepository({
    id: 'source-lens-controller-test',
    rootPath: initialState.workspace.rootPath,
    mainFilePath: initialState.workspace.mainFilePath,
    files: Object.fromEntries(
      Object.entries(initialState.workspace.files).map(([filePath, file]) => [
        filePath,
        file.contents
      ])
    ),
    languageId: 'plaintext'
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(<SourceLensHarness initialState={initialState} />)
  })
}

function createLensState(source: string): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
  const mathStart = source.indexOf('$x$')
  return applySelectedSourceRange(
    rendered,
    createSourceRangeForOffsets(rendered, mathStart, mathStart + '$x$'.length)
  )
}

function createCodeCaretState(source: string, offset: number): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
  return applySelectedRenderedPositions(
    applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
    [{ pageIndex: 0, x: 72, y: 100, height: 16, kind: 'text' }]
  )
}

function createInvisibleTargetState(
  source: string,
  start: number,
  end: number
): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
  const candidateRange = createSourceRangeForOffsets(rendered, start)
  const selected = applySelectedRenderedPositions(
    applySelectedSourceRange(rendered, candidateRange),
    [{ pageIndex: 0, x: 72, y: 100, height: 16, kind: 'text' }]
  )
  const targeted = applyDocumentTargetMoveIntent(
    selected,
    createDocumentTargetMoveIntent({
      candidateRange,
      direction: 'right',
      target: {
        kind: 'invisibleSource',
        range: createSourceRangeForOffsets(rendered, start, end)
      }
    })
  )
  if (!targeted) {
    throw new Error('Expected invisible source target state')
  }
  return targeted
}

function createProviderCoarseTargetState(
  source: string,
  start: number,
  end: number
): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
  const candidateRange = createSourceRangeForOffsets(rendered, start)
  const selected = applySelectedRenderedPositions(
    applySelectedSourceRange(rendered, candidateRange),
    [{ pageIndex: 0, x: 72, y: 100, height: 16, kind: 'text' }]
  )
  const targeted = applyDocumentTargetMoveIntent(
    selected,
    createDocumentTargetMoveIntent({
      candidateRange,
      direction: 'right',
      target: {
        kind: 'providerCoarse',
        range: createSourceRangeForOffsets(rendered, start, end),
        openEnded: true
      }
    })
  )
  if (!targeted) {
    throw new Error('Expected provider-coarse target state')
  }
  return targeted
}

function createMathDraft(state: EditorState, source: string): SourceLensDraft {
  const mathStart = source.indexOf('$x$')
  return {
    range: createSourceRangeForOffsets(state, mathStart, mathStart + '$x$'.length),
    value: '$x$',
    originalValue: '$x$',
    anchorBoxes: [],
    sourceRevision: state.workspace.sourceRevision,
    triggerKind: 'inline-math'
  }
}

function createWholeCallArgumentInsertionDraft(
  state: EditorState,
  source: string,
  nextSource: string
): SourceLensDraft {
  const ownerRange = createSourceRangeForOffsets(state, 0, source.length)
  return {
    range: ownerRange,
    ownerRange,
    value: nextSource,
    originalValue: source,
    sourceEditPlan: { replacement: nextSource },
    anchorBoxes: state.selectedRenderedSelectionBoxes,
    sourceRevision: state.workspace.sourceRevision,
    presentation: 'inline-function-argument'
  }
}

function readRepositorySource(): string | undefined {
  const currentRepository = requireRepository()
  return currentRepository
    .getSnapshot()
    .files.get(requireMainFile(currentRepository.getSnapshot()))
    ?.text.getText()
}

function requireRepository(): MonacoWorkspaceSourceRepository {
  if (!repository) {
    throw new Error('Expected source repository')
  }
  return repository
}
