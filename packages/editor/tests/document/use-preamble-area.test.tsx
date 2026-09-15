// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../src/editor/state'
import { EditorSourceRuntime } from '../../src/editor/source-repository/editor-source-runtime'
import {
  useDocumentPreambleArea,
  type DocumentPreambleAreaController
} from '../../src/document/preamble-area/use-preamble-area'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  root = null
  container = null
  runtime?.dispose()
  runtime = null
})

describe('Document Preamble Area controller', () => {
  test('defers automatic Document feedback until the user confirms Preamble', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    const state = applySelectedSourceRange(rendered, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const mounted = await renderController({ state, prefix })

    act(() => {
      expect(mounted.getController().openForSourceEdit({
        range: prefix,
        activation: 'automatic-document-feedback'
      })).toBe(true)
    })

    expect(mounted.getController().pendingOpenPrompt).toEqual(prefix)
    expect(mounted.getController().hasSession()).toBe(false)
    expect(mounted.getController().visible).toBe(false)
    expect(mounted.getState().activeEditingSurface).toBe('document')

    act(() => {
      expect(mounted.getController().confirmOpenPrompt()).toBe(true)
    })

    expect(mounted.getController().pendingOpenPrompt).toBeNull()
    expect(mounted.getController().visible).toBe(true)
    expect(mounted.getState().activeEditingSurface).toBe('preamble')
  })

  test('opens provider-owned Preamble feedback directly when automatic entry is enabled', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    const state = applySelectedSourceRange(rendered, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const mounted = await renderController({
      state,
      prefix,
      automaticEntryEnabled: true
    })

    act(() => {
      expect(mounted.getController().openForSourceEdit({
        range: prefix,
        activation: 'automatic-document-feedback'
      })).toBe(true)
    })

    expect(mounted.getController().pendingOpenPrompt).toBeNull()
    expect(mounted.getController().hasSession()).toBe(true)
    expect(mounted.getState().activeEditingSurface).toBe('preamble')
  })

  test('dismisses a stale automatic Preamble prompt without changing the source', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    const body = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: source.indexOf('Introduction'), end: source.indexOf('Introduction') }
    })!
    const state = applySelectedSourceRange(rendered, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const mounted = await renderController({ state, prefix })

    act(() => {
      mounted.getController().openForSourceEdit({
        range: prefix,
        activation: 'automatic-document-feedback'
      })
      mounted.setState((current) => applySelectedSourceRange(current, body))
    })
    await act(async () => { await Promise.resolve() })

    expect(mounted.getController().pendingOpenPrompt).toBeNull()
    expect(mounted.getController().hasSession()).toBe(false)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('hands typed text from the prompt into a Preamble draft without touching canonical source', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    const state = applySelectedSourceRange(rendered, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const mounted = await renderController({ state, prefix })

    act(() => {
      mounted.getController().openForSourceEdit({
        range: prefix,
        activation: 'automatic-document-feedback'
      })
      const arrowPreventDefault = vi.fn()
      expect(mounted.getController().handleOpenPromptKeyDown({
        key: 'ArrowRight', altKey: false, ctrlKey: false, metaKey: false,
        preventDefault: arrowPreventDefault
      } as unknown as ReactKeyboardEvent<HTMLElement>)).toBe(false)
      expect(arrowPreventDefault).not.toHaveBeenCalled()
      const textPreventDefault = vi.fn()
      expect(mounted.getController().handleOpenPromptKeyDown({
        key: 'X', altKey: false, ctrlKey: false, metaKey: false,
        preventDefault: textPreventDefault
      } as unknown as ReactKeyboardEvent<HTMLElement>)).toBe(true)
      expect(textPreventDefault).toHaveBeenCalledTimes(1)
    })

    expect(mounted.getController().pendingOpenPrompt).toBeNull()
    expect(mounted.getController().inputModel?.model.getValue()).toBe('X\n= Introduction\n')
    expect(mounted.getState().activeEditingSurface).toBe('preamble')
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('retains a prompted initial edit before handing continuation input to Preamble', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const state = applySelectedSourceRange(rendered, caret)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const mounted = await renderController({ state, prefix })

    act(() => {
      expect(mounted.getController().openForSourceEdit({
        range: caret,
        activation: 'automatic-document-feedback',
        initialEdit: {
          replacement: '$$',
          selection: { start: 1, end: 1 }
        }
      })).toBe(true)
      expect(mounted.getController().insertPendingOpenText('x')).toBe(true)
    })

    expect(mounted.getController().pendingOpenPrompt).toBeNull()
    expect(mounted.getController().inputModel?.model.getValue()).toBe(`$x$${source}`)
    expect(mounted.getState().activeEditingSurface).toBe('preamble')
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('queries Prefix only after external animation returns to the canonical preview', async () => {
    const source = '#let title = "Hello"\n= #title'
    const pages = [{ pageIndex: 0, pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }]
    const canonical = applyRenderedSvgPages(createInitialEditorState(source), pages)
    const prefix = createSourceRangeForSelection({ source, mainFilePath: canonical.workspace.mainFilePath,
      selection: { start: 0, end: 21 } })!
    const state = applyRenderedSvgPages({ ...canonical, externalEditTransition: {
      kind: 'external-edit-transition-preview', sessionId: 1, draftRevision: 1,
      phaseIndex: 1, phaseCount: 3, phase: 'add', typing: true,
      filePath: canonical.workspace.mainFilePath,
      draftFiles: { [canonical.workspace.mainFilePath]: source.slice(0, -1) },
      focusKind: 'heading', focusPreview: '', focusRange: prefix, originalCompileStatus: 'success'
    } }, pages)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    const rendered = await renderController({ state, prefix, documentPrefixRange })
    expect(documentPrefixRange).not.toHaveBeenCalled()
    await act(async () => rendered.setState(canonical))
    expect(documentPrefixRange).toHaveBeenCalledTimes(1)
    expect(documentPrefixRange.mock.calls[0][0].workspace.files[canonical.workspace.mainFilePath].contents).toBe(source)
  })

  test('accepts the post-input caret beyond canonical EOF without recompiling a selection move', async () => {
    const source = 'Body.'
    const state = applyRenderedSvgPages(createInitialEditorState(source), [{ pageIndex: 0,
      pageSize: { width: 595, height: 842 }, svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }])
    const prefix = createSourceRangeForSelection({ source, mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 } })!
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix })
    act(() => rendered.getController().toggle())
    // Monaco publishes the changed model before its final cursor event.
    act(() => rendered.getController().changeDraft('//abcdef\nBody.', 9, { start: 5, end: 5 }))
    const draft = rendered.getState().preamblePreview!
    act(() => rendered.getController().activate({ start: 8, end: 8 }))
    expect(rendered.getState().selectedSourceRange?.start.offset).toBe(8)
    expect(rendered.getState().selectedSourceRange?.end.offset).toBe(8)
    expect(rendered.getState().preamblePreview?.selectedSourceRange?.end.offset).toBe(8)
    expect(rendered.getState().preamblePreview?.draftRevision).toBe(draft.draftRevision)
    expect(rendered.getState().workspace).toBe(state.workspace)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('leaves an untouched temporary Preamble without waiting for its compile-only preview', async () => {
    const source = 'Body.'
    const renderedState = applyRenderedSvgPages(createInitialEditorState(source), [{ pageIndex: 0,
      pageSize: { width: 595, height: 842 }, svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }])
    const prefix = createSourceRangeForSelection({ source, mainFilePath: renderedState.workspace.mainFilePath,
      selection: { start: 0, end: 0 } })!
    const state = applySelectedSourceRange(renderedState, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix })
    act(() => {
      expect(rendered.getController().openForDocumentBoundaryMove(prefix, 'up')).toBe(true)
    })
    expect(rendered.getController().hasSession()).toBe(false)
    expect(rendered.getController().pendingOpenPrompt).toEqual(prefix)
    act(() => {
      expect(rendered.getController().confirmOpenPrompt()).toBe(true)
    })
    expect(rendered.getState().preamblePreview?.draftSource).toBe('\nBody.')
    act(() => rendered.getController().exitToDocument('right'))
    expect(rendered.getController().hasSession()).toBe(false)
    expect(rendered.getState().activeEditingSurface).toBe('document')
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('reports the requested boundary direction after returning ownership to Document', async () => {
    const source = '#let x = 1\n\ntest'
    const renderedState = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: renderedState.workspace.mainFilePath,
      selection: { start: 0, end: source.indexOf('test') }
    })!
    const state = applySelectedSourceRange(renderedState, prefix)
    const onDocumentExitRequested = vi.fn()
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({
      state,
      prefix,
      onDocumentExitRequested
    })

    act(() => rendered.getController().toggle())
    act(() => rendered.getController().exitToDocument('down'))
    await act(async () => { await Promise.resolve() })

    expect(rendered.getState().activeEditingSurface).toBe('document')
    expect(onDocumentExitRequested).toHaveBeenCalledOnce()
    expect(onDocumentExitRequested).toHaveBeenCalledWith('down')
  })

  test('activates Document from a restored Split source surface without a Preamble draft', async () => {
    const source = '= Introduction\n'
    const initial = createInitialEditorState(source)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const state: EditorState = {
      ...initial,
      mode: 'split',
      activeEditingSurface: 'source'
    }
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix })

    act(() => rendered.getController().activateDocument())

    expect(rendered.getState().activeEditingSurface).toBe('document')
  })

  test('keeps edits out of canonical history until a successful draft is finished', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const rendered = await renderController({ state: initial, prefix })
    await act(async () => { await Promise.resolve() })

    act(() => rendered.getController().toggle())
    const nextPrefix = '#set text(size: 12pt)\n'
    const nextSource = `${nextPrefix}= Introduction\n`
    act(() => rendered.getController().changeDraft(
      nextSource,
      nextPrefix.length,
      { start: nextPrefix.length, end: nextPrefix.length }
    ))

    expect(runtime.repository.getModel(initial.workspace.mainFilePath).getValue()).toBe(source)
    expect(rendered.getState().preamblePreview?.draftSource).toBe(nextSource)

    act(() => rendered.setState((state) => applyRenderedSvgPages(state, [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])))
    await act(async () => { await Promise.resolve() })
    act(() => rendered.getController().activateDocument())

    expect(runtime.repository.getModel(initial.workspace.mainFilePath).getValue()).toBe(nextSource)
    expect(rendered.getState().preamblePreview).toBeNull()
    expect(rendered.getState().activeEditingSurface).toBe('document')
    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(runtime.repository.getModel(initial.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('finishes a failed draft at the last successfully compiled preamble', async () => {
    const prefixSource = '#set text(size: 10pt)\n'
    const source = `${prefixSource}= Introduction\n`
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const rendered = await renderController({ state: initial, prefix })
    await act(async () => { await Promise.resolve() })
    act(() => rendered.getController().toggle())

    const successfulPrefix = '#set text(size: 12pt)\n'
    const successfulSource = `${successfulPrefix}= Introduction\n`
    act(() => rendered.getController().changeDraft(
      successfulSource,
      successfulPrefix.length,
      { start: successfulPrefix.length, end: successfulPrefix.length }
    ))
    act(() => rendered.setState((state) => applyRenderedSvgPages(state, [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])))
    await act(async () => { await Promise.resolve() })

    const failedPrefix = '#set text(size: '
    const failedSource = `${failedPrefix}= Introduction\n`
    act(() => rendered.getController().changeDraft(
      failedSource,
      failedPrefix.length,
      { start: failedPrefix.length, end: failedPrefix.length }
    ))
    act(() => rendered.setState((state) => ({
      ...state,
      compileStatus: 'failed',
      compileError: 'expected expression'
    })))
    act(() => rendered.getController().activateDocument())

    expect(runtime.repository.getModel(initial.workspace.mainFilePath).getValue())
      .toBe(successfulSource)
    expect(rendered.getState().activeEditingSurface).toBe('document')
  })

  test('queries the canonical Prefix while a leading blank uses an anchor preview', async () => {
    const source = '\n= Introduction\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const blankLineCaret = createSourceRangeForSelection({
      source,
      mainFilePath: rendered.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const anchored = applyDocumentTargetMoveIntent(rendered, {
      kind: 'placeholder-anchor',
      range: blankLineCaret
    })!
    const state = applyRenderedSvgPages(anchored, rendered.preview.svgPages)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 1 }
    })!
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    expect(state.preview.snapshot.sourceRevision).toBe(
      state.workspace.sourceRevision + 1
    )

    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    const controller = await renderController({ state, prefix, documentPrefixRange })
    await act(async () => {
      await Promise.resolve()
    })

    expect(documentPrefixRange).toHaveBeenCalledTimes(1)
    expect(controller.getController().range).toEqual(prefix)
    expect(controller.getController().openForDocumentBoundaryMove(blankLineCaret, 'up'))
      .toBe(true)
    expect(controller.getController().hasSession()).toBe(false)
    expect(controller.getState().activeEditingSurface).toBe('document')
    act(() => {
      expect(controller.getController().confirmOpenPrompt()).toBe(true)
    })

    await act(async () => {
      await Promise.resolve()
    })
    expect(controller.getState().activeEditingSurface).toBe('preamble')
    expect(controller.getController().visible).toBe(true)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('waits for the successful preview revision before querying Prefix', async () => {
    const source = '= Introduction\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const state = {
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: rendered.workspace.sourceRevision + 1
      }
    }
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    await renderController({ state, prefix, documentPrefixRange })
    await act(async () => {
      await Promise.resolve()
    })

    expect(state.preview.snapshot.sourceRevision).not.toBe(state.workspace.sourceRevision)
    expect(documentPrefixRange).not.toHaveBeenCalled()
  })

  test('does not serialize the filesystem tree when refreshing the Prefix range', async () => {
    const source = '= Introduction\n'
    const base = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const filePath = base.workspace.mainFilePath
    const state = {
      ...base,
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
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: filePath,
      selection: { start: 0, end: 0 }
    })!
    const documentPrefixRange = vi.fn().mockResolvedValue(prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    await renderController({ state, prefix, documentPrefixRange })
    await act(async () => { await Promise.resolve() })

    const request = documentPrefixRange.mock.calls[0]?.[0]
    expect(request?.workspace.resources).toEqual({})
    expect(request?.workspace).not.toHaveProperty('filePaths')
  })

  test('reopens a real first-line blank after leaving it for Document', async () => {
    const source = '\n= Introduction\n'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const boundary = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 1, end: 1 }
    })!
    const state = applySelectedSourceRange(initial, boundary)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 1 }
    })!
    runtime = new EditorSourceRuntime({ workspace: state.workspace })

    const rendered = await renderController({ state, prefix })
    await act(async () => {
      await Promise.resolve()
    })

    act(() => {
      expect(rendered.controller.openForDocumentBoundaryMove(boundary, 'up')).toBe(true)
    })
    expect(rendered.getController().hasSession()).toBe(false)
    act(() => {
      expect(rendered.getController().confirmOpenPrompt()).toBe(true)
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(rendered.getState().activeEditingSurface).toBe('preamble')
    expect(rendered.getController().visible).toBe(true)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)

    act(() => rendered.getController().exitToDocument('down'))
    act(() => {
      expect(rendered.getController().openForDocumentBoundaryMove(boundary, 'up')).toBe(true)
    })

    expect(rendered.getState().activeEditingSurface).toBe('document')
    expect(rendered.getController().pendingOpenPrompt).toEqual(prefix)
    act(() => {
      expect(rendered.getController().confirmOpenPrompt()).toBe(true)
    })

    expect(rendered.getState().activeEditingSurface).toBe('preamble')
    expect(rendered.getController().visible).toBe(true)
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })
  test('accepts queued input before the Preamble window mounts and commits it with one canonical Undo', async () => {
    const source = 'Body.'
    const renderedState = applyRenderedSvgPages(createInitialEditorState(source), [{ pageIndex: 0,
      pageSize: { width: 595, height: 842 }, svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }])
    const prefix = createSourceRangeForSelection({ source, mainFilePath: renderedState.workspace.mainFilePath,
      selection: { start: 0, end: 0 } })!
    const state = applySelectedSourceRange(renderedState, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix })
    const controller = rendered.getController()
    act(() => {
      expect(controller.openForDocumentBoundaryMove(prefix, 'up')).toBe(true)
      expect(controller.hasSession()).toBe(false)
      expect(controller.confirmOpenPrompt()).toBe(true)
      expect(controller.insertText('中文')).toBe(true)
      expect(controller.insertText(' 😀')).toBe(true)
    })
    const draft = rendered.getController().inputModel!
    expect(draft.model.getValue()).toBe('中文 😀\nBody.')
    expect(rendered.getState().preamblePreview?.draftSource).toBe(draft.model.getValue())
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
    act(() => rendered.setState((current) => applyRenderedSvgPages(current, [{ pageIndex: 0,
      pageSize: { width: 595, height: 842 }, svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }])))
    act(() => rendered.getController().activateDocument())
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe('中文 😀\nBody.')
    expect(draft.model.isDisposed()).toBe(true)
    expect(controller.insertText('Late')).toBe(false)
    await act(async () => { await runtime?.repository.undo(state.workspace.mainFilePath) })
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })

  test('keeps direct input in Document while a directional Preamble prompt is pending', async () => {
    const source = 'Body.'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: source.length, end: source.length }
    })!
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const state = applySelectedSourceRange(initial, caret)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix })

    act(() => {
      expect(rendered.getController().openForDocumentBoundaryMove(caret, 'up')).toBe(true)
    })
    const preventDefault = vi.fn()
    act(() => {
      expect(rendered.getController().handleOpenPromptKeyDown({
        key: '$', altKey: false, ctrlKey: false, metaKey: false,
        preventDefault
      } as unknown as ReactKeyboardEvent<HTMLElement>)).toBe(false)
    })

    expect(preventDefault).not.toHaveBeenCalled()
    expect(rendered.getController().pendingOpenPrompt).toBeNull()
    expect(rendered.getController().hasSession()).toBe(false)
    expect(rendered.getState().activeEditingSurface).toBe('document')

    act(() => {
      expect(rendered.getController().openForDocumentBoundaryMove(caret, 'up')).toBe(true)
      expect(rendered.getController().preparePendingOpenInput()).toBe(false)
    })
    expect(rendered.getController().pendingOpenPrompt).toBeNull()
  })

  test('opens a prompted semantic move at its requested Prefix offset', async () => {
    const prefixSource = '#let title = "Hello"\n'
    const source = `${prefixSource}= #title\n`
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const origin = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: prefixSource.length, end: prefixSource.length }
    })!
    const candidate = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 5, end: 5 }
    })!
    const targetRange = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: prefixSource.length }
    })!
    const state = applySelectedSourceRange(initial, origin)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix: targetRange })

    act(() => {
      expect(rendered.getController().openForDocumentMove(candidate, {
        kind: 'invisibleSource',
        range: targetRange
      })).toBe(true)
    })
    expect(rendered.getState().activeEditingSurface).toBe('document')
    expect(rendered.getController().pendingOpenPrompt).toEqual(targetRange)

    act(() => {
      expect(rendered.getController().confirmOpenPrompt()).toBe(true)
    })

    expect(rendered.getState().activeEditingSurface).toBe('preamble')
    expect(rendered.getState().selectedSourceRange?.start.offset).toBe(5)
    expect(rendered.getState().selectedSourceRange?.end.offset).toBe(5)
  })

  test('leaves triggered insertions at an empty Prefix body boundary in Document', async () => {
    const source = 'Body.'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const state = applySelectedSourceRange(initial, prefix)
    runtime = new EditorSourceRuntime({ workspace: state.workspace })
    const rendered = await renderController({ state, prefix })

    for (const replacement of ['$$', '#']) {
      act(() => {
        expect(rendered.getController().openForSourceEdit({
          range: prefix,
          initialEdit: {
            replacement,
            selection: { start: 1, end: 1 }
          }
        })).toBe(false)
      })
    }

    expect(rendered.getController().hasSession()).toBe(false)
    expect(rendered.getController().pendingOpenPrompt).toBeNull()
    expect(rendered.getState().activeEditingSurface).toBe('document')
    expect(runtime.repository.getModel(state.workspace.mainFilePath).getValue()).toBe(source)
  })
})

async function renderController({
  state,
  prefix,
  documentPrefixRange = vi.fn().mockResolvedValue(prefix),
  automaticEntryEnabled = false,
  onDocumentExitRequested
}: {
  state: EditorState
  prefix: NonNullable<EditorState['selectedSourceRange']>
  documentPrefixRange?: ReturnType<typeof vi.fn>
  automaticEntryEnabled?: boolean
  onDocumentExitRequested?: (direction: 'right' | 'down') => void
}): Promise<{
  controller: DocumentPreambleAreaController
  getController(): DocumentPreambleAreaController
  getState(): EditorState
  setState(update: SetStateAction<EditorState>): void
}> {
  let controller: DocumentPreambleAreaController | null = null
  let latestState = state
  let updateState: Dispatch<SetStateAction<EditorState>> | null = null
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        api={{
          documentPrefixRange
        } as unknown as TylinaApi['documentIntelligence']}
        onController={(next) => {
          controller = next
        }}
        onState={(next) => {
          latestState = next
        }}
        onSetState={(next) => {
          updateState = next
        }}
        automaticEntryEnabled={automaticEntryEnabled}
        onDocumentExitRequested={onDocumentExitRequested}
      />
    )
  })

  if (!controller) throw new Error('controller did not render')
  return {
    controller,
    getController: () => controller!,
    getState: () => latestState,
    setState: (update) => updateState?.(update)
  }
}

function ControllerHarness({
  initialState,
  api,
  onController,
  onState,
  onSetState,
  automaticEntryEnabled,
  onDocumentExitRequested
}: {
  initialState: EditorState
  api: TylinaApi['documentIntelligence']
  onController(controller: DocumentPreambleAreaController): void
  onState(state: EditorState): void
  onSetState(setState: Dispatch<SetStateAction<EditorState>>): void
  automaticEntryEnabled: boolean
  onDocumentExitRequested?: (direction: 'right' | 'down') => void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  onState(state)
  onSetState(setState)
  onController(useDocumentPreambleArea({
    api,
    repository: runtime!.repository,
    state,
    stateRef,
    setState,
    available: true,
    automaticEntryEnabled,
    onDocumentExitRequested
  }))
  return null
}
