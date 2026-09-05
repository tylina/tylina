import { describe, expect, test } from 'vitest'
import type { DocumentContext } from '@tylina/document-intelligence'

import { createDocumentSelectionActionModel } from '../../../../../packages/editor/src/document/selection-action-model'

describe('Document selection action model', () => {
  test('waits for provider context before exposing source-mutating formatting actions', () => {
    expect(createDocumentSelectionActionModel({
      context: null,
      selectedVisualStructure: null,
      hasTextColorAction: true
    })).toEqual({
      contextKind: 'unknown',
      showBlockType: false,
      formatCommands: [],
      showTextColor: false,
      visualTool: null
    })
  })

  test.each(['paragraph', 'heading', 'bulletList', 'numberedList', 'termList'] as const)(
    'offers block and inline actions for provider-confirmed %s content',
    (kind) => {
      const model = createDocumentSelectionActionModel({
        context: createContext(kind),
        selectedVisualStructure: null,
        hasTextColorAction: true
      })

      expect(model.showBlockType).toBe(true)
      expect(model.formatCommands).toEqual([
        'toggleStrong',
        'toggleEmphasis',
        'toggleUnderline',
        'toggleRaw',
        'toggleStrikethrough',
        'toggleHighlight'
      ])
      expect(model.showTextColor).toBe(true)
    }
  )

  test.each(['raw', 'math', 'mixed'] as const)(
    'keeps unsupported %s selections on semantic navigation and Lens actions',
    (kind) => {
      expect(createDocumentSelectionActionModel({
        context: createContext(kind),
        selectedVisualStructure: null,
        hasTextColorAction: true
      })).toMatchObject({
        contextKind: kind,
        showBlockType: false,
        formatCommands: [],
        showTextColor: false
      })
    }
  )

  test('replaces formatting with a visual editor for a whole provider-confirmed structure', () => {
    const table = createDocumentSelectionActionModel({
      context: createContext('paragraph'),
      selectedVisualStructure: { kind: 'table', wholeSelection: true },
      hasTextColorAction: true
    })
    const mermaid = createDocumentSelectionActionModel({
      context: createContext('paragraph'),
      selectedVisualStructure: { kind: 'mermaid', wholeSelection: false },
      hasTextColorAction: true
    })

    expect(table).toMatchObject({
      showBlockType: false,
      formatCommands: [],
      showTextColor: false,
      visualTool: 'table'
    })
    expect(mermaid).toMatchObject({
      showBlockType: false,
      formatCommands: [],
      showTextColor: false,
      visualTool: 'mermaid'
    })
  })

  test('keeps formatting beside a table tool for text selected inside a table', () => {
    const model = createDocumentSelectionActionModel({
      context: createContext('paragraph'),
      selectedVisualStructure: { kind: 'table', wholeSelection: false },
      hasTextColorAction: false
    })

    expect(model.showBlockType).toBe(true)
    expect(model.formatCommands).not.toHaveLength(0)
    expect(model.showTextColor).toBe(false)
    expect(model.visualTool).toBe('table')
  })
})

function createContext(kind: DocumentContext['kind']): DocumentContext {
  return {
    kind,
    styles: [],
    range: {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', line: 0, column: 0, offset: 0 },
      end: { path: '/workspace/main.typ', line: 0, column: 4, offset: 4 }
    }
  }
}
