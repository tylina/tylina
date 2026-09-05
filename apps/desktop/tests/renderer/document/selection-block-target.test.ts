import { describe, expect, test } from 'vitest'
import type { DocumentContext, SourceRange } from '@tylina/document-intelligence'

import { createSelectionBlockTarget } from '../../../../../packages/editor/src/document/selection-block-target'

const filePath = '/workspace/main.typ'
const blockRange = createRange(0, 9)
const context: DocumentContext = {
  kind: 'paragraph',
  range: blockRange,
  styles: [],
  structuralActions: {
    range: blockRange,
    duplicateBelow: true,
    insertBelow: true,
    delete: true
  }
}
const boxes = [{ pageIndex: 0, x: 12, y: 24, width: 80, height: 14 }]

describe('selection block target', () => {
  test('creates a captured block target only for an exact provider-confirmed block selection', () => {
    expect(createSelectionBlockTarget({
      context,
      selectedRange: blockRange,
      boxes,
      sourceRevision: 7,
      renderGeneration: 11
    })).toEqual({
      activation: 'selection',
      context,
      triggerRange: blockRange,
      boxes,
      sourceRevision: 7,
      renderGeneration: 11
    })

    expect(createSelectionBlockTarget({
      context,
      selectedRange: createRange(1, 8),
      boxes,
      sourceRevision: 7,
      renderGeneration: 11
    })).toBeNull()
  })

  test('requires current rendered geometry before exposing structure actions', () => {
    expect(createSelectionBlockTarget({
      context,
      selectedRange: blockRange,
      boxes: [],
      sourceRevision: 7,
      renderGeneration: 11
    })).toBeNull()
  })

  test('targets provider-confirmed nested node actions without replacing block context', () => {
    const nestedRange = createRange(2, 7)
    const nestedContext: DocumentContext = {
      ...context,
      structuralActions: {
        range: nestedRange,
        duplicateBelow: true,
        insertBelow: false,
        delete: false
      }
    }

    expect(createSelectionBlockTarget({
      context: nestedContext,
      selectedRange: nestedRange,
      boxes,
      sourceRevision: 7,
      renderGeneration: 11
    })).toEqual({
      activation: 'selection',
      context: { ...nestedContext, range: nestedRange },
      triggerRange: nestedRange,
      boxes,
      sourceRevision: 7,
      renderGeneration: 11
    })
  })
})

function createRange(start: number, end: number): SourceRange {
  return {
    filePath,
    start: { path: filePath, line: 0, column: start, offset: start },
    end: { path: filePath, line: 0, column: end, offset: end }
  }
}
