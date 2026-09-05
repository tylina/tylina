import { describe, expect, test } from 'vitest'

import { createSymbolInsertionTarget } from '../../../../../packages/editor/src/symbols/insertion-target'

describe('symbol insertion target', () => {
  test('uses Monaco selection for Source without requiring Document range state', () => {
    expect(createSymbolInsertionTarget({
      activeSurface: 'source',
      sourceFilePath: '/project/chapter.typ',
      sourceSelection: { start: 14, end: 18 },
      documentRange: null
    })).toEqual({ filePath: '/project/chapter.typ', startOffset: 14, endOffset: 18 })
  })

  test('does not guess the beginning of a Source file without a known selection', () => {
    expect(createSymbolInsertionTarget({
      activeSurface: 'source',
      sourceFilePath: '/project/chapter.typ',
      sourceSelection: null,
      documentRange: null
    })).toBeNull()
  })

  test('uses the provider-backed range for Document insertion', () => {
    expect(createSymbolInsertionTarget({
      activeSurface: 'document',
      sourceFilePath: '/project/main.typ',
      sourceSelection: { start: 2, end: 2 },
      documentRange: {
        filePath: '/project/main.typ',
        start: { path: '/project/main.typ', line: 1, column: 3, offset: 11 },
        end: { path: '/project/main.typ', line: 1, column: 3, offset: 11 }
      }
    })).toEqual({ filePath: '/project/main.typ', startOffset: 11, endOffset: 11 })
  })

  test('does not substitute the outer Document range for an active source-lens caret', () => {
    expect(createSymbolInsertionTarget({
      activeSurface: 'document',
      hasActiveSourceLens: true,
      sourceFilePath: '/project/main.typ',
      sourceSelection: null,
      documentRange: {
        filePath: '/project/main.typ',
        start: { path: '/project/main.typ', line: 1, column: 1, offset: 8 },
        end: { path: '/project/main.typ', line: 1, column: 8, offset: 15 }
      }
    })).toBeNull()
  })
})
