import { describe, expect, test } from 'vitest'

import {
  createDocumentInlineMarkupBreakPlan,
  type DocumentInlineMarkup,
  type SourceRange
} from './index'

const filePath = '/workspace/main.typ'

describe('Document inline markup paragraph breaks', () => {
  test('splits a pair and preserves formatting on both sides', () => {
    const source = '*bold*'
    const plan = createDocumentInlineMarkupBreakPlan({
      source,
      filePath,
      offset: 3,
      inlineMarkups: [markup(source, 'strong', 0, 1, 5, 6)],
      breakText: '\n\n'
    })

    expect(applyPlan(source, plan)).toBe('*bo*\n\n*ld*')
    expect(plan?.selectionStartOffset).toBe('*bo*\n\n*'.length)
    expect(plan?.selectionEndOffset).toBe(plan?.selectionStartOffset)
  })

  test('closes and reopens a provider-ordered nested markup chain', () => {
    const source = '*A _BC_ D*'
    const innerStart = source.indexOf('_')
    const innerEnd = source.lastIndexOf('_') + 1
    const caret = source.indexOf('C')
    const plan = createDocumentInlineMarkupBreakPlan({
      source,
      filePath,
      offset: caret,
      inlineMarkups: [
        markup(source, 'emph', innerStart, innerStart + 1, innerEnd - 1, innerEnd),
        markup(source, 'strong', 0, 1, source.length - 1, source.length)
      ],
      breakText: '\n\n'
    })

    expect(applyPlan(source, plan)).toBe('*A _B_*\n\n*_C_ D*')
    expect(plan?.selectionStartOffset).toBe('*A _B_*\n\n*_'.length)
  })

  test.each([
    {
      name: 'start',
      offset: 1,
      expected: '\n\n*bold*',
      selection: '\n\n*'.length
    },
    {
      name: 'end',
      offset: 5,
      expected: '*bold*\n\n',
      selection: '*bold*\n\n'.length
    }
  ])('avoids an empty pair at the content $name', ({
    offset,
    expected,
    selection
  }) => {
    const source = '*bold*'
    const plan = createDocumentInlineMarkupBreakPlan({
      source,
      filePath,
      offset,
      inlineMarkups: [markup(source, 'strong', 0, 1, 5, 6)],
      breakText: '\n\n'
    })

    expect(applyPlan(source, plan)).toBe(expected)
    expect(plan?.selectionStartOffset).toBe(selection)
  })

  test('leaves inline raw to its provider-backed source Lens flow', () => {
    const source = '`raw`'
    expect(createDocumentInlineMarkupBreakPlan({
      source,
      filePath,
      offset: 2,
      inlineMarkups: [markup(source, 'raw', 0, 1, 4, 5)],
      breakText: '\n\n'
    })).toBeNull()
  })
})

function markup(
  source: string,
  kind: DocumentInlineMarkup['kind'],
  start: number,
  contentStart: number,
  contentEnd: number,
  end: number
): DocumentInlineMarkup {
  return {
    kind,
    range: range(0, source, start, end),
    openingMarkerRange: range(0, source, start, contentStart),
    contentRange: range(0, source, contentStart, contentEnd),
    closingMarkerRange: range(0, source, contentEnd, end)
  }
}

function range(
  line: number,
  source: string,
  start: number,
  end: number
): SourceRange {
  return {
    filePath,
    start: { path: filePath, offset: start, line, column: start },
    end: { path: filePath, offset: end, line, column: end }
  }
}

function applyPlan(
  source: string,
  plan: ReturnType<typeof createDocumentInlineMarkupBreakPlan>
): string | null {
  if (!plan) return null
  const edit = plan.edits[0]!
  return (
    source.slice(0, edit.startOffset) +
    edit.replacement +
    source.slice(edit.endOffset)
  )
}
