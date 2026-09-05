// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  DocumentInlineMarkup,
  DocumentTarget
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentInlineMarkupTargetProjection,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { projectWorkspaceSourceChange } from '../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import {
  useDocumentPlannedInput,
  type DocumentPlannedInputController
} from '../../../../../packages/editor/src/document/use-document-planned-input'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  runtime?.dispose()
  runtime = null
})

describe('Document planned input inside inline markup', () => {
  test('commits ordinary metacharacters exactly and keeps the raw projection active', async () => {
    const setup = createInlineRawSetup('`a`', 2)
    const openInputSourceLens = vi.fn(() => true)
    const { input, stateRef } = await renderInput({
      ...setup,
      openInputSourceLens
    })

    for (const text of ['#', '$', '*', '\\']) {
      input.insertText(text)
    }

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('`a#$*\\`')
    expect(stateRef.current.documentInlineMarkupProjection?.markups[0]?.contentRange)
      .toMatchObject({
        start: { offset: 1 },
        end: { offset: 6 }
      })
    expect(setup.prepareSourceEdit).not.toHaveBeenCalled()
    expect(openInputSourceLens).not.toHaveBeenCalled()
  })

  test('routes a closing backtick to a source-backed Lens without changing canonical source', async () => {
    const setup = createInlineRawSetup('Before `ab` after', 9)
    const openInputSourceLens = vi.fn((_draft: SourceLensDraft, _text: string) => true)
    const { input } = await renderInput({ ...setup, openInputSourceLens })

    expect(input.insertText('`')).toEqual({ status: 'source-lens' })

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('Before `ab` after')
    expect(openInputSourceLens).toHaveBeenCalledWith(
      expect.objectContaining({
        value: '`ab`',
        originalValue: '`ab`',
        initialSelection: { start: 2, end: 2 },
        triggerKind: 'inline-raw'
      }),
      '`'
    )
  })

  test('commits an IME result exactly inside raw content', async () => {
    const setup = createInlineRawSetup('`a`', 2)
    const { input, sourceCommands } = await renderInput(setup)

    expect(sourceCommands.beginComposition()).toBe(true)
    sourceCommands.updateComposition('候选')
    input.commitComposition('#中')

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('`a#中`')
    expect(setup.prepareSourceEdit).not.toHaveBeenCalled()
  })

  test('splits confirmed strong source around a paragraph break synchronously', async () => {
    const source = 'Before *bold* after'
    const caret = source.indexOf('bold') + 2
    const setup = createInlineMarkupSetup(source, caret, {
      kind: 'strong',
      range: sourceRange(source.indexOf('*'), source.lastIndexOf('*') + 1),
      openingMarkerRange: sourceRange(source.indexOf('*'), source.indexOf('*') + 1),
      contentRange: sourceRange(source.indexOf('bold'), source.indexOf('bold') + 4),
      closingMarkerRange: sourceRange(source.lastIndexOf('*'), source.lastIndexOf('*') + 1)
    })
    const { input, stateRef } = await renderInput(setup)

    input.insertBreak('paragraph')

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('Before *bo*\n\n*ld* after')
    expect(stateRef.current.selectedSourceRange).toMatchObject({
      start: { offset: 'Before *bo*\n\n*'.length },
      end: { offset: 'Before *bo*\n\n*'.length }
    })
  })

  test('writes a real Typst line break without splitting confirmed strong source', async () => {
    const source = '*bold*'
    const caret = 3
    const setup = createInlineMarkupSetup(source, caret, {
      kind: 'strong',
      range: sourceRange(0, 6),
      openingMarkerRange: sourceRange(0, 1),
      contentRange: sourceRange(1, 5),
      closingMarkerRange: sourceRange(5, 6)
    })
    const { input } = await renderInput(setup)

    input.insertBreak('line')

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('*bo\\\nld*')
  })

  test('routes a raw newline to Lens instead of inserting an invalid delimiter', async () => {
    const setup = createInlineRawSetup('`ab`', 2)
    const openInputSourceLens = vi.fn(() => true)
    const { input } = await renderInput({ ...setup, openInputSourceLens })

    expect(input.insertBreak('line')).toEqual({ status: 'source-lens' })
    expect(runtime!.repository.getModel('/untitled/main.typ').getValue()).toBe('`ab`')
    expect(openInputSourceLens).toHaveBeenCalledWith(
      expect.objectContaining({ triggerKind: 'inline-raw' }),
      '\n'
    )
  })

  test('keeps canonical source unchanged until selected text replacement validates', async () => {
    const source = 'Before *bold* after'
    const start = source.indexOf('bold')
    const state = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(start, start + 'bold'.length)
    )
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    const { input, stateRef } = await renderInput({
      state,
      target: { kind: 'text', range: sourceRange(start) },
      prepareSourceEdit: vi.fn(),
      validateWorkspace
    })

    expect(input.insertText('#x')).toEqual({
      status: 'pending-selection-replacement'
    })
    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
    expect(stateRef.current.documentComposition?.draftSource)
      .toBe('Before *\\#x* after')

    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe('Before *\\#x* after')
    })
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({
            contents: 'Before *\\#x* after'
          })
        })
      })
    })
  })

  test('opens Lens when selected source replacement would not compile', async () => {
    const source = '*bold*'
    const state = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length - 1, source.length)
    )
    const openInputSourceLens = vi.fn(() => true)
    const { input, stateRef } = await renderInput({
      state,
      target: { kind: 'text', range: sourceRange(source.length - 1) },
      prepareSourceEdit: vi.fn(),
      validateWorkspace: vi.fn().mockResolvedValue({ valid: false }),
      openInputSourceLens
    })

    input.insertText('x')

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
    await vi.waitFor(() => {
      expect(stateRef.current.documentComposition).toBeNull()
      expect(openInputSourceLens).toHaveBeenCalledWith(
        expect.objectContaining({
          value: '*',
          originalValue: '*',
          initialSelection: { start: 0, end: 1 }
        }),
        'x'
      )
    })
    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
  })

  test('coalesces rapid selected text input and ignores stale validation', async () => {
    const source = 'Before *bold* after'
    const start = source.indexOf('bold')
    const state = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(start, start + 'bold'.length)
    )
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    const { input, stateRef } = await renderInput({
      state,
      target: { kind: 'text', range: sourceRange(start) },
      prepareSourceEdit: vi.fn(),
      validateWorkspace
    })

    input.insertText('#')
    input.insertText('x')

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
    expect(stateRef.current.documentComposition?.draftSource)
      .toBe('Before *\\#x* after')
    expect(validateWorkspace).toHaveBeenCalledTimes(2)
    expect(validateWorkspace.mock.calls[0]?.[0].workspace.files[
      '/untitled/main.typ'
    ].contents).toBe('Before *\\#* after')
    expect(validateWorkspace.mock.calls[1]?.[0].workspace.files[
      '/untitled/main.typ'
    ].contents).toBe('Before *\\#x* after')

    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe('Before *\\#x* after')
    })
  })

  test('validates an IME commit over an expanded selection before canonical commit', async () => {
    const source = '*bold*'
    const state = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(1, 5)
    )
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    const { input, sourceCommands, stateRef } = await renderInput({
      state,
      target: { kind: 'text', range: sourceRange(1) },
      prepareSourceEdit: vi.fn(),
      validateWorkspace
    })

    expect(sourceCommands.beginComposition()).toBe(true)
    sourceCommands.updateComposition('候选')
    expect(input.commitComposition('#中')).toEqual({
      status: 'pending-selection-replacement'
    })

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
    expect(stateRef.current.documentComposition?.draftSource)
      .toBe('*\\#中*')
    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe('*\\#中*')
    })
  })

  test('replaces selected inline raw content exactly after validation', async () => {
    const setup = createInlineRawSetup('`ab`', 2)
    const state = applySelectedSourceRange(setup.state, sourceRange(1, 3))
    const validateWorkspace = vi.fn().mockResolvedValue({ valid: true })
    const { input, stateRef } = await renderInput({
      ...setup,
      state,
      validateWorkspace
    })

    input.insertText('#x')

    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('`ab`')
    expect(stateRef.current.documentComposition?.draftSource).toBe('`#x`')
    await vi.waitFor(() => {
      expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
        .toBe('`#x`')
    })
  })

  test('routes structural input over a raw selection to the whole raw Lens', async () => {
    const setup = createInlineRawSetup('Before `ab` after', 9)
    const state = applySelectedSourceRange(setup.state, sourceRange(8, 10))
    const openInputSourceLens = vi.fn(() => true)
    const { input } = await renderInput({
      ...setup,
      state,
      openInputSourceLens
    })

    expect(input.insertText('`')).toEqual({ status: 'source-lens' })
    expect(runtime!.repository.getModel('/untitled/main.typ').getValue())
      .toBe('Before `ab` after')
    expect(openInputSourceLens).toHaveBeenCalledWith(
      expect.objectContaining({
        value: '`ab`',
        originalValue: '`ab`',
        initialSelection: { start: 1, end: 3 },
        triggerKind: 'inline-raw'
      }),
      '`'
    )
  })
})

function createInlineRawSetup(source: string, caret: number) {
  const markup = inlineRawMarkup(source)
  return createInlineMarkupSetup(source, caret, markup)
}

function createInlineMarkupSetup(
  source: string,
  caret: number,
  markup: DocumentInlineMarkup
) {
  const target: DocumentTarget = {
    kind: 'text',
    range: sourceRange(caret),
    inlineMarkups: [markup],
    openEnded: false,
    textInputPlanning: false
  }
  const state = applyDocumentInlineMarkupTargetProjection(
    applySelectedSourceRange(createInitialEditorState(source), sourceRange(caret)),
    target
  )
  return {
    state,
    target,
    prepareSourceEdit: vi.fn()
  }
}

async function renderInput({
  state,
  target,
  prepareSourceEdit,
  validateWorkspace = vi.fn().mockResolvedValue({ valid: true }),
  openInputSourceLens
}: {
  state: EditorState
  target: DocumentTarget
  prepareSourceEdit: ReturnType<typeof vi.fn>
  validateWorkspace?: ReturnType<typeof vi.fn>
  openInputSourceLens?: (draft: SourceLensDraft, text: string) => boolean
}) {
  const stateRef = { current: state }
  runtime = new EditorSourceRuntime({ workspace: state.workspace })
  runtime.setChangeHandler((change) => {
    stateRef.current = projectWorkspaceSourceChange(stateRef.current, change)
  })
  const sourceCommands = new DocumentSourceCommands({
    repository: () => runtime!.repository,
    getState: () => stateRef.current,
    setState(update) {
      stateRef.current = update(stateRef.current)
    }
  })
  let input: DocumentPlannedInputController | null = null
  root = createRoot(document.createElement('div'))
  await act(async () => {
    root?.render(
      <Harness
        stateRef={stateRef}
        sourceCommands={sourceCommands}
        documentIntelligence={
          {
            prepareSourceEdit,
            validateWorkspace
          } as unknown as TylinaApi['documentIntelligence']
        }
        openInputSourceLens={openInputSourceLens}
        onController={(controller) => { input = controller }}
      />
    )
  })
  const activeInput = input as DocumentPlannedInputController | null
  if (!activeInput) throw new Error('planned input controller did not render')
  activeInput.noteDocumentTarget(target)
  return {
    input: activeInput,
    sourceCommands,
    stateRef
  }
}

function Harness({
  stateRef,
  sourceCommands,
  documentIntelligence,
  openInputSourceLens,
  onController
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  openInputSourceLens?: (draft: SourceLensDraft, text: string) => boolean
  onController(controller: DocumentPlannedInputController): void
}): null {
  onController(useDocumentPlannedInput({
    documentIntelligence,
    editorStateRef: stateRef,
    sourceCommands,
    openInputSourceLens
  }))
  return null
}

function inlineRawMarkup(source: string): DocumentInlineMarkup {
  const start = source.indexOf('`')
  const end = source.lastIndexOf('`') + 1
  return {
    kind: 'raw',
    markerProjection: 'escapedMarkup',
    range: sourceRange(start, end),
    openingMarkerRange: sourceRange(start, start + 1),
    contentRange: sourceRange(start + 1, end - 1),
    closingMarkerRange: sourceRange(end - 1, end)
  }
}

function sourceRange(offset: number, endOffset = offset) {
  return {
    filePath: '/untitled/main.typ',
    start: {
      path: '/untitled/main.typ',
      offset,
      line: 0,
      column: offset
    },
    end: {
      path: '/untitled/main.typ',
      offset: endOffset,
      line: 0,
      column: endOffset
    }
  }
}
