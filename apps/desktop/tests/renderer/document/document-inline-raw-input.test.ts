import { describe, expect, test } from 'vitest'
import type {
  DocumentInlineMarkup,
  DocumentTarget
} from '@tylina/document-intelligence'

import {
  canInsertDocumentInlineRawTextDirectly,
  createDocumentInlineRawSourceLensDraft,
  inlineRawMarkupForDocumentTarget,
  resolveDocumentInlineRawInputTarget,
  resolveDocumentInlineRawSelectionTarget
} from '../../../../../packages/editor/src/document/document-inline-raw-input'
import {
  applyDocumentInlineMarkupTargetProjection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'

describe('Document inline raw input', () => {
  test('keeps ordinary raw characters literal instead of Typst-escaping them', () => {
    const { state, target, markup } = inlineRawState('`a`', 2)
    const projected = applyDocumentInlineMarkupTargetProjection(state, target)
    const resolved = resolveDocumentInlineRawInputTarget({
      state: projected,
      fallback: null
    })

    expect(resolved?.markup).toEqual(markup)
    for (const text of ['#', '$', '*', '_', '\\', '[x]', '中文']) {
      expect(canInsertDocumentInlineRawTextDirectly(text)).toBe(true)
    }
    expect(canInsertDocumentInlineRawTextDirectly('`')).toBe(false)
    expect(canInsertDocumentInlineRawTextDirectly('\n')).toBe(false)
  })

  test('creates a source-backed Lens for input that can close inline raw', () => {
    const { state, target, markup } = inlineRawState('Before `ab` after', 9)
    const projected = applyDocumentInlineMarkupTargetProjection(state, target)
    const resolved = resolveDocumentInlineRawInputTarget({
      state: projected,
      fallback: null
    })
    if (!resolved) throw new Error('inline raw target did not resolve')

    expect(createDocumentInlineRawSourceLensDraft({
      state: projected,
      target: resolved
    })).toMatchObject({
      range: markup.range,
      ownerRange: target.range,
      value: '`ab`',
      originalValue: '`ab`',
      initialSelection: { start: 2, end: 2 },
      triggerKind: 'inline-raw'
    })
  })

  test('resolves an expanded selection only inside provider-confirmed raw content', () => {
    const { state, target, markup } = inlineRawState('Before `ab` after', 9)
    const projected = applyDocumentInlineMarkupTargetProjection(state, target)
    const selected = applySelectedSourceRange(
      projected,
      sourceRange(state.workspace.mainFilePath, 8, 10)
    )
    const resolved = resolveDocumentInlineRawSelectionTarget({
      state: selected,
      fallback: null
    })

    expect(resolved?.markup).toEqual(markup)
    expect(createDocumentInlineRawSourceLensDraft({
      state: selected,
      target: resolved!
    })).toMatchObject({
      value: '`ab`',
      initialSelection: { start: 1, end: 3 },
      triggerKind: 'inline-raw'
    })

    expect(resolveDocumentInlineRawSelectionTarget({
      state: applySelectedSourceRange(
        projected,
        sourceRange(state.workspace.mainFilePath, 7, 10)
      ),
      fallback: null
    })).toBeNull()
  })

  test('only accepts provider-confirmed raw content as a raw input target', () => {
    const { target, markup } = inlineRawState('`a`', 2)
    expect(inlineRawMarkupForDocumentTarget(target)).toEqual(markup)
    expect(inlineRawMarkupForDocumentTarget({
      ...target,
      inlineMarkups: [{ ...markup, kind: 'strong' }]
    })).toBeNull()
  })
})

function inlineRawState(source: string, caret: number): {
  state: EditorState
  target: DocumentTarget
  markup: DocumentInlineMarkup
} {
  const pairStart = source.indexOf('`')
  const pairEnd = source.lastIndexOf('`') + 1
  const state = applySelectedRenderedPositions(
    applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [{
        pageIndex: 0,
        pageSize: { width: 100, height: 100 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
      }]),
      sourceRange(statePath(source), caret, caret)
    ),
    [{
      kind: 'text',
      pageIndex: 0,
      x: 20,
      y: 20,
      height: 12
    }]
  )
  const markup: DocumentInlineMarkup = {
    kind: 'raw',
    markerProjection: 'escapedMarkup',
    range: sourceRange(state.workspace.mainFilePath, pairStart, pairEnd),
    openingMarkerRange: sourceRange(
      state.workspace.mainFilePath,
      pairStart,
      pairStart + 1
    ),
    contentRange: sourceRange(
      state.workspace.mainFilePath,
      pairStart + 1,
      pairEnd - 1
    ),
    closingMarkerRange: sourceRange(
      state.workspace.mainFilePath,
      pairEnd - 1,
      pairEnd
    )
  }
  return {
    state,
    markup,
    target: {
      kind: 'text',
      range: sourceRange(state.workspace.mainFilePath, caret, caret),
      inlineMarkups: [markup],
      openEnded: false,
      textInputPlanning: false
    }
  }
}

function statePath(_source: string): string {
  return '/untitled/main.typ'
}

function sourceRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
