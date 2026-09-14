import { describe, expect, test } from 'vitest'

import {
  documentPreambleViewportEndOffset,
  isSourceRangeInsideDocumentPrefix,
  isSourceRangeWithinDocumentPrefixEditingRange,
  shouldApplyDocumentPreambleSelection,
  shouldOpenDocumentPrefixForBoundaryMove,
  shouldOpenDocumentPrefixForTarget,
  shouldPreambleOwnSourceEdit,
  shouldRequestDocumentPreambleExitAfterDown
} from '../../src/document/preamble-area/model'

const range = (start: number, end: number) => ({
  filePath: '/workspace/main.typ',
  start: { path: '/workspace/main.typ', offset: start, line: 0, column: start },
  end: { path: '/workspace/main.typ', offset: end, line: 0, column: end }
})

describe('Document Preamble Area model', () => {
  test('preserves Monaco anchor direction while a backward drag keeps the same bounds', () => {
    expect(shouldApplyDocumentPreambleSelection({
      current: { start: 18, end: 4 },
      requested: { start: 4, end: 18 }
    })).toBe(false)
    expect(shouldApplyDocumentPreambleSelection({
      current: { start: 4, end: 17 },
      requested: { start: 4, end: 18 }
    })).toBe(true)
  })

  test('only treats canonical ranges inside the same file prefix as prefix navigation', () => {
    expect(isSourceRangeInsideDocumentPrefix(range(12, 12), range(0, 24))).toBe(true)
    expect(isSourceRangeInsideDocumentPrefix(range(25, 25), range(0, 24))).toBe(false)
    expect(isSourceRangeInsideDocumentPrefix(range(24, 24), range(0, 24))).toBe(false)
    expect(isSourceRangeWithinDocumentPrefixEditingRange(
      range(24, 24),
      range(0, 24)
    )).toBe(true)
    expect(isSourceRangeInsideDocumentPrefix(
      { ...range(12, 12), filePath: '/workspace/other.typ' },
      range(0, 24)
    )).toBe(false)
  })

  test('keeps a collapsed insertion at the Prefix body boundary in Document', () => {
    const prefix = range(0, 24)
    expect(shouldPreambleOwnSourceEdit({
      candidate: range(24, 24),
      prefix,
      hasInitialEdit: true
    })).toBe(false)
    expect(shouldPreambleOwnSourceEdit({
      candidate: range(24, 24),
      prefix,
      hasInitialEdit: false
    })).toBe(true)
    expect(shouldPreambleOwnSourceEdit({
      candidate: range(12, 12),
      prefix,
      hasInitialEdit: true
    })).toBe(true)
    expect(shouldPreambleOwnSourceEdit({
      candidate: range(20, 24),
      prefix,
      hasInitialEdit: true
    })).toBe(true)
    expect(shouldPreambleOwnSourceEdit({
      candidate: range(0, 0),
      prefix: range(0, 0),
      hasInitialEdit: true
    })).toBe(false)
  })

  test('keeps the first visual line outside the Prefix viewport', () => {
    expect(documentPreambleViewportEndOffset('\n= Introduction', 1)).toBe(0)
    expect(documentPreambleViewportEndOffset('\r\n= Introduction', 2)).toBe(0)
    expect(documentPreambleViewportEndOffset('#let x = 1\n\n= Introduction', 12)).toBe(11)
    expect(documentPreambleViewportEndOffset('#let x = 1\n', 11)).toBe(11)
  })

  test('exits on Down only after Monaco cannot move within the last Prefix line', () => {
    const boundary = {
      beforeSelection: { start: 12, end: 12 },
      afterSelection: { start: 12, end: 12 },
      selectionLine: 1,
      prefixEndLine: 1,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      suggestWidgetVisible: false
    }

    expect(shouldRequestDocumentPreambleExitAfterDown(boundary)).toBe(true)
    expect(shouldRequestDocumentPreambleExitAfterDown({
      ...boundary,
      suggestWidgetVisible: true
    })).toBe(false)
    expect(shouldRequestDocumentPreambleExitAfterDown({
      ...boundary,
      afterSelection: { start: 20, end: 20 }
    })).toBe(false)
    expect(shouldRequestDocumentPreambleExitAfterDown({
      ...boundary,
      selectionLine: 2
    })).toBe(false)
  })

  test('only replaces Lens-owning targets inside the Prefix range', () => {
    const prefix = range(0, 24)
    expect(shouldOpenDocumentPrefixForTarget({
      kind: 'text',
      range: range(6, 6)
    }, prefix)).toBe(false)
    expect(shouldOpenDocumentPrefixForTarget({
      kind: 'visibleStructure',
      range: range(4, 12)
    }, prefix)).toBe(false)
    expect(shouldOpenDocumentPrefixForTarget({
      kind: 'invisibleSource',
      range: range(4, 12)
    }, prefix)).toBe(true)
    expect(shouldOpenDocumentPrefixForTarget({
      kind: 'providerCoarse',
      range: range(4, 12)
    }, prefix)).toBe(true)
    expect(shouldOpenDocumentPrefixForTarget({
      kind: 'invisibleSource',
      range: range(20, 28)
    }, prefix)).toBe(false)
  })

  test('opens Prefix when Up leaves the first source line', () => {
    const prefix = range(0, 0)
    expect(shouldOpenDocumentPrefixForBoundaryMove({
      candidate: range(8, 8),
      direction: 'up',
      prefix
    })).toBe(true)
    expect(shouldOpenDocumentPrefixForBoundaryMove({
      candidate: range(8, 8),
      direction: 'left',
      prefix
    })).toBe(false)
    expect(shouldOpenDocumentPrefixForBoundaryMove({
      candidate: range(8, 8),
      direction: 'up',
      prefix: range(0, 4)
    })).toBe(true)
    expect(shouldOpenDocumentPrefixForBoundaryMove({
      candidate: {
        ...range(8, 8),
        start: { ...range(8, 8).start, line: 1 },
        end: { ...range(8, 8).end, line: 1 }
      },
      direction: 'up',
      prefix
    })).toBe(false)
  })

  test('opens a real leading blank line as Prefix without treating it as temporary', () => {
    const leadingBlankPrefix = {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', offset: 0, line: 0, column: 0 },
      end: { path: '/workspace/main.typ', offset: 1, line: 1, column: 0 }
    }
    const firstDocumentTargetBoundary = {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', offset: 1, line: 1, column: 0 },
      end: { path: '/workspace/main.typ', offset: 1, line: 1, column: 0 }
    }

    expect(shouldOpenDocumentPrefixForBoundaryMove({
      candidate: firstDocumentTargetBoundary,
      direction: 'up',
      prefix: leadingBlankPrefix
    })).toBe(true)
    expect(shouldOpenDocumentPrefixForBoundaryMove({
      candidate: {
        ...firstDocumentTargetBoundary,
        start: { ...firstDocumentTargetBoundary.start, offset: 10, line: 2 },
        end: { ...firstDocumentTargetBoundary.end, offset: 10, line: 2 }
      },
      direction: 'up',
      prefix: leadingBlankPrefix
    })).toBe(false)
  })
})
