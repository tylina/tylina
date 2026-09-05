import { describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { createDocumentSelectionLadderController } from '../../../../../packages/editor/src/document/selection-ladder-controller'

describe('Document selection ladder controller', () => {
  test('applies a provider parent only while the requested source revision is current', async () => {
    const source = '#box[Text]'
    const child = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 5, end: 9 }
    })!
    const parent = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: source.length }
    })!
    let state = applySelectedSourceRange(createInitialEditorState(source), child)
    const api = {
      selectionLadderForSourceRange: vi.fn().mockResolvedValue([child, parent])
    } as unknown as TylinaApi['documentIntelligence']
    const controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    controller.expand()
    await Promise.resolve()
    await Promise.resolve()

    expect(api.selectionLadderForSourceRange).toHaveBeenCalledWith({
      workspace: expect.any(Object),
      filePath: '/untitled/main.typ',
      startOffset: 5,
      endOffset: 9
    })
    expect(state.selectedSourceRange).toEqual(parent)
  })

  test('uses a local provider range once and then selects the complete source', async () => {
    const source = 'First paragraph.\n\nSecond paragraph.\n'
    const caretOffset = source.indexOf('paragraph')
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: caretOffset, end: caretOffset }
    })!
    const paragraph = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: 'First paragraph.'.length }
    })!
    const wholeSource = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: source.length }
    })!
    let state = applySelectedSourceRange(createInitialEditorState(source), caret)
    const api = {
      selectionLadderForSourceRange: vi.fn().mockResolvedValue([paragraph, wholeSource])
    } as unknown as TylinaApi['documentIntelligence']
    const controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    controller.selectAll()
    await vi.waitFor(() => expect(state.selectedSourceRange).toEqual(paragraph))
    controller.selectAll()

    expect(state.selectedSourceRange).toEqual(wholeSource)
    expect(api.selectionLadderForSourceRange).toHaveBeenCalledOnce()
  })

  test('scoped Select All skips inline ladder steps and starts at content', async () => {
    const source = '#block[*Keyword:* concise and clear.]\n'
    const caretOffset = source.indexOf('Keyword') + 2
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: caretOffset, end: caretOffset }
    })!
    const strong = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: {
        start: source.indexOf('*Keyword'),
        end: source.indexOf(':*') + 2
      }
    })!
    const paragraph = {
      ...createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: {
          start: source.indexOf('*Keyword'),
          end: source.indexOf(']')
        }
      })!,
      selectAllScope: 'content' as const
    }
    let state = applySelectedSourceRange(createInitialEditorState(source), caret)
    const api = {
      selectionLadderForSourceRange: vi.fn().mockResolvedValue([
        strong,
        paragraph
      ])
    } as unknown as TylinaApi['documentIntelligence']
    const controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    await controller.selectAll()

    expect(state.selectedSourceRange).toEqual(paragraph)
    expect(state.selectionLadderStack).toEqual([caret])
  })

  test('coalesces two rapid select-all intents into the complete source', async () => {
    const source = 'First paragraph.\n\nSecond paragraph.\n'
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 2, end: 2 }
    })!
    const paragraph = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: 'First paragraph.'.length }
    })!
    let resolveRanges!: (ranges: typeof paragraph[]) => void
    const ranges = new Promise<typeof paragraph[]>((resolve) => {
      resolveRanges = resolve
    })
    let state = applySelectedSourceRange(createInitialEditorState(source), caret)
    const api = {
      selectionLadderForSourceRange: vi.fn().mockReturnValue(ranges)
    } as unknown as TylinaApi['documentIntelligence']
    const setState = (update: EditorState | ((current: EditorState) => EditorState)) => {
      state = typeof update === 'function' ? update(state) : update
    }
    const controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState
    })

    controller.selectAll()
    controller.selectAll()
    resolveRanges([paragraph])
    await vi.waitFor(() => {
      expect(state.selectedSourceRange?.start.offset).toBe(0)
      expect(state.selectedSourceRange?.end.offset).toBe(source.length)
    })
    expect(api.selectionLadderForSourceRange).toHaveBeenCalledOnce()
  })

  test('starts a new Select All session when selection changes during an older request', async () => {
    const source = 'First paragraph.\n\nSecond paragraph.\n'
    const firstCaret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 2, end: 2 }
    })!
    const secondCaretOffset = source.indexOf('Second') + 2
    const secondCaret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: secondCaretOffset, end: secondCaretOffset }
    })!
    const firstParagraph = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: 'First paragraph.'.length }
    })!
    const secondParagraph = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: {
        start: source.indexOf('Second'),
        end: source.indexOf('Second') + 'Second paragraph.'.length
      }
    })!
    let resolveFirst!: (ranges: typeof firstParagraph[]) => void
    const firstRequest = new Promise<typeof firstParagraph[]>((resolve) => {
      resolveFirst = resolve
    })
    let state = applySelectedSourceRange(createInitialEditorState(source), firstCaret)
    const api = {
      selectionLadderForSourceRange: vi.fn()
        .mockReturnValueOnce(firstRequest)
        .mockResolvedValueOnce([secondParagraph])
    } as unknown as TylinaApi['documentIntelligence']
    const controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    controller.selectAll()
    state = applySelectedSourceRange(state, secondCaret)
    controller.selectAll()
    await vi.waitFor(() => expect(state.selectedSourceRange).toEqual(secondParagraph))

    resolveFirst([firstParagraph])
    await Promise.resolve()
    expect(state.selectedSourceRange).toEqual(secondParagraph)
    expect(api.selectionLadderForSourceRange).toHaveBeenCalledTimes(2)
  })

  test('retains the provider clipboard projection on a selected Raw body', async () => {
    const source = '#box[\n  ```typ\n  let value = 1\n    value + 1\n  ```\n]\n'
    const caretOffset = source.indexOf('value = 1')
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: caretOffset, end: caretOffset }
    })!
    const bodyStart = source.indexOf('let value')
    const bodyEnd = source.indexOf('value + 1') + 'value + 1'.length
    const body = {
      ...createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: { start: bodyStart, end: bodyEnd }
      })!,
      clipboardText: 'let value = 1\n  value + 1'
    }
    let state = applySelectedSourceRange(createInitialEditorState(source), caret)
    const controller = createDocumentSelectionLadderController({
      api: {
        selectionLadderForSourceRange: vi.fn().mockResolvedValue([body])
      } as unknown as TylinaApi['documentIntelligence'],
      getState: () => state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    controller.selectAll()
    await vi.waitFor(() => expect(state.selectedSourceRange).toBe(body))

    expect(state.selectedSourceRange?.clipboardText)
      .toBe('let value = 1\n  value + 1')
  })

  test('uses an explicit table scope before the complete source and retains its TSV projection', async () => {
    const source = 'Before\n\n#table(columns: 2, [A], [B], [1], [2])\n\nAfter\n'
    const caretOffset = source.indexOf('[1]') + 1
    const caret = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: caretOffset, end: caretOffset }
    })!
    const cell = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: caretOffset, end: caretOffset + 1 }
    })!
    const tableStart = source.indexOf('#table')
    const tableEnd = source.indexOf('\n\nAfter')
    const table = {
      ...createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: { start: tableStart, end: tableEnd }
      })!,
      selectAllScope: 'structure' as const,
      clipboardText: 'A\tB\n1\t2'
    }
    let state = applySelectedSourceRange(createInitialEditorState(source), caret)
    const api = {
      selectionLadderForSourceRange: vi.fn().mockResolvedValue([cell, table])
    } as unknown as TylinaApi['documentIntelligence']
    const controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    controller.selectAll()
    controller.selectAll()
    await vi.waitFor(() => expect(state.selectedSourceRange).toBe(table))

    expect(state.selectedSourceRange?.clipboardText).toBe('A\tB\n1\t2')

    controller.selectAll()
    await vi.waitFor(() => {
      expect(state.selectedSourceRange?.start.offset).toBe(0)
      expect(state.selectedSourceRange?.end.offset).toBe(source.length)
    })
    expect(api.selectionLadderForSourceRange).toHaveBeenCalledOnce()

    controller.selectAll()
    controller.shrink()
    expect(state.selectedSourceRange).toBe(table)
  })
})
