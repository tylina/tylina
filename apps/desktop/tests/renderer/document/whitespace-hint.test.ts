import { describe, expect, test } from 'vitest'

import {
  createDocumentWhitespaceHint,
  isDocumentBlankLineInsertionPoint,
  type DocumentWhitespaceHintState
} from '../../../../../packages/editor/src/document/whitespace-hint'

const mainFilePath = '/untitled/main.typ'

describe('document whitespace hint', () => {
  test('describes repeated spaces before the document caret for a compact visual hint', () => {
    const source = 'Alpha   \n'

    expect(createDocumentWhitespaceHint(stateAt(source, 'Alpha   '.length))).toEqual({
      kind: 'spaces',
      count: 3,
      label: '3␣'
    })
  })

  test('does not describe a single trailing space as a visual hint', () => {
    const source = 'Alpha \n'

    expect(createDocumentWhitespaceHint(stateAt(source, 'Alpha '.length))).toBeNull()
  })

  test('handles leading spaces at the start of the document without looping', () => {
    const source = '   Alpha\n'

    expect(createDocumentWhitespaceHint(stateAt(source, 3))).toEqual({
      kind: 'spaces',
      count: 3,
      label: '3␣'
    })
  })

  test('handles leading spaces after a line break without looping', () => {
    const source = 'Alpha\n   Beta\n'

    expect(createDocumentWhitespaceHint(stateAt(source, source.indexOf('Beta')))).toEqual({
      kind: 'spaces',
      count: 3,
      label: '3␣'
    })
  })

  test('describes consecutive blank lines before the document caret for a compact visual hint', () => {
    const source = 'Alpha\n\n\nBeta\n'

    expect(createDocumentWhitespaceHint(stateAt(source, source.indexOf('Beta')))).toEqual({
      kind: 'blank-lines',
      count: 2,
      label: '2↵'
    })
  })

  test('omits the leading one for a single blank line visual hint', () => {
    const source = 'Alpha\n\nBeta\n'

    expect(createDocumentWhitespaceHint(stateAt(source, source.indexOf('Beta')))).toEqual({
      kind: 'blank-lines',
      count: 1,
      label: '↵'
    })
  })

  test('handles leading blank lines without looping when caret moves upward into them', () => {
    const source = '\n\n= Tylina\n'

    expect(createDocumentWhitespaceHint(stateAt(source, 0))).toEqual({
      kind: 'blank-lines',
      count: 1,
      label: '↵'
    })
    expect(createDocumentWhitespaceHint(stateAt(source, 1))).toEqual({
      kind: 'blank-lines',
      count: 2,
      label: '2↵'
    })
  })

  test('does not describe whitespace while the source editor owns split focus', () => {
    const source = 'Alpha   \n'

    expect(
      createDocumentWhitespaceHint({
        ...stateAt(source, 'Alpha   '.length),
        mode: 'split',
        activeEditingSurface: 'source'
      })
    ).toBeNull()
  })
})

describe('blank-line insertion point', () => {
  test('accepts empty and whitespace-only source lines independently of hint style', () => {
    expect(isDocumentBlankLineInsertionPoint(stateAt('', 0))).toBe(true)
    expect(isDocumentBlankLineInsertionPoint(stateAt('Alpha\n   \nBeta', 8))).toBe(true)
  })

  test('rejects content lines, source focus, and non-collapsed selections', () => {
    expect(isDocumentBlankLineInsertionPoint(stateAt('Alpha', 2))).toBe(false)
    expect(isDocumentBlankLineInsertionPoint({
      ...stateAt('\n', 0),
      activeEditingSurface: 'source'
    })).toBe(false)
    const selection = stateAt('Alpha', 0)
    expect(isDocumentBlankLineInsertionPoint({
      ...selection,
      selectedSourceRange: {
        ...selection.selectedSourceRange!,
        end: { ...selection.selectedSourceRange!.end, offset: 1, column: 1 }
      }
    })).toBe(false)
  })
})

function stateAt(source: string, offset: number): DocumentWhitespaceHintState {
  return {
    mode: 'document',
    activeEditingSurface: 'document',
    workspace: {
      mainFilePath,
      files: {
        [mainFilePath]: { contents: source }
      }
    },
    selectedSourceRange: {
      filePath: mainFilePath,
      start: sourcePosition(source, offset),
      end: sourcePosition(source, offset)
    }
  }
}

function sourcePosition(source: string, offset: number): {
  path: string
  offset: number
  line: number
  column: number
} {
  const before = source.slice(0, offset)
  const lines = before.split('\n')

  return {
    path: mainFilePath,
    offset,
    line: lines.length - 1,
    column: lines.at(-1)?.length ?? 0
  }
}
