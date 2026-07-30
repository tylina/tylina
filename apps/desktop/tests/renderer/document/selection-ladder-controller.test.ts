import { describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { readDocumentSelectionClipboardProjection } from '../../../src/renderer/src/editor/selection-clipboard-projection'
import { createDocumentSelectionLadderController } from '../../../src/renderer/src/document/selection-ladder-controller'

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
    let controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState
    })

    controller.selectAll()
    controller = createDocumentSelectionLadderController({
      api,
      getState: () => state,
      setState
    })
    controller.selectAll()
    resolveRanges([paragraph])
    await vi.waitFor(() => {
      expect(state.selectedSourceRange?.start.offset).toBe(0)
      expect(state.selectedSourceRange?.end.offset).toBe(source.length)
    })
    expect(api.selectionLadderForSourceRange).toHaveBeenCalledOnce()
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

    expect(readDocumentSelectionClipboardProjection(
      state.selectedSourceRange!,
      source.slice(bodyStart, bodyEnd)
    )).toBe('let value = 1\n  value + 1')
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

    expect(readDocumentSelectionClipboardProjection(
      state.selectedSourceRange!,
      source.slice(tableStart, tableEnd)
    )).toBe('A\tB\n1\t2')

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
