import { describe, expect, test } from 'vitest'

import {
  createMonacoInlayHintCache,
  createMonacoInlayHints,
  getMonacoInlayHintLspItem,
  resolveMonacoInlayHint
} from '../../../../../../../packages/editor/src/source-editor/monaco/inlay-hints'
import {
  createMonacoCompletionList,
  getMonacoCompletionLspItem,
  resolveMonacoCompletionSuggestion
} from '../../../../../../../packages/editor/src/source-editor/monaco/completion'
import {
  createMonacoColorPresentations,
  createMonacoDocumentColors,
  createMonacoDocumentLinks,
  createMonacoDefinitionLinks,
  createMonacoDocumentHighlights,
  createMonacoDocumentSymbols,
  createMonacoFoldingRanges,
  createMonacoHover,
  createMonacoPrepareRename,
  createMonacoReferenceLocations,
  createMonacoSelectionRanges,
  createMonacoTextEdits,
  createMonacoWorkspaceEdit
} from '../../../../../../../packages/editor/src/source-editor/monaco/language-features'

const COMPLETION_ITEM_KINDS = {
  class: 12,
  file: 7,
  function: 2,
  keyword: 5,
  method: 3,
  module: 9,
  property: 10,
  reference: 8,
  snippet: 6,
  text: 1,
  value: 11,
  variable: 4
}

const DOCUMENT_HIGHLIGHT_KINDS = {
  text: 1,
  read: 2,
  write: 3
}

const FOLDING_RANGE_KINDS = {
  comment: 1,
  imports: 2,
  region: 3
}

const INLAY_HINT_KINDS = {
  type: 1,
  parameter: 2
}

describe('Monaco source editor language features: document features', () => {
  test('maps LSP document colors to Monaco color information without inventing ranges', () => {
    expect(
      createMonacoDocumentColors({
        response: [
          {
            range: {
              start: { line: 0, character: 7 },
              end: { line: 0, character: 18 }
            },
            color: {
              red: 0.2,
              green: 0.4,
              blue: 0.6,
              alpha: 0.8
            }
          },
          {
            range: {
              start: { line: 2, character: 10 },
              end: { line: 2, character: 23 }
            },
            color: {
              red: 1,
              green: 0,
              blue: 0,
              alpha: 1
            }
          },
          {
            range: {
              start: { line: 4, character: 0 },
              end: { line: 4, character: 8 }
            },
            color: {
              red: 2,
              green: 0,
              blue: 0,
              alpha: 1
            }
          },
          {
            color: {
              red: 0,
              green: 0,
              blue: 0,
              alpha: 1
            }
          }
        ]
      })
    ).toEqual([
      {
        range: {
          startLineNumber: 1,
          startColumn: 8,
          endLineNumber: 1,
          endColumn: 19
        },
        color: {
          red: 0.2,
          green: 0.4,
          blue: 0.6,
          alpha: 0.8
        }
      },
      {
        range: {
          startLineNumber: 3,
          startColumn: 11,
          endLineNumber: 3,
          endColumn: 24
        },
        color: {
          red: 1,
          green: 0,
          blue: 0,
          alpha: 1
        }
      }
    ])

    expect(createMonacoDocumentColors({ response: null })).toEqual([])
  })

  test('maps LSP color presentations to Monaco color presentations', () => {
    expect(
      createMonacoColorPresentations({
        response: [
          {
            label: 'rgb("#336699")',
            textEdit: {
              range: {
                start: { line: 0, character: 7 },
                end: { line: 0, character: 18 }
              },
              newText: 'rgb("#336699")'
            },
            additionalTextEdits: [
              {
                range: {
                  start: { line: 2, character: 0 },
                  end: { line: 2, character: 0 }
                },
                newText: '#set text(fill: red)\n'
              }
            ]
          },
          {
            label: 'luma(40%)'
          },
          {
            textEdit: {
              range: {
                start: { line: 3, character: 0 },
                end: { line: 3, character: 5 }
              },
              newText: 'red'
            }
          }
        ]
      })
    ).toEqual([
      {
        label: 'rgb("#336699")',
        textEdit: {
          range: {
            startLineNumber: 1,
            startColumn: 8,
            endLineNumber: 1,
            endColumn: 19
          },
          text: 'rgb("#336699")'
        },
        additionalTextEdits: [
          {
            range: {
              startLineNumber: 3,
              startColumn: 1,
              endLineNumber: 3,
              endColumn: 1
            },
            text: '#set text(fill: red)\n'
          }
        ]
      },
      {
        label: 'luma(40%)'
      }
    ])

    expect(createMonacoColorPresentations({ response: null })).toEqual([])
  })

  test('maps LSP folding ranges to Monaco folding ranges without inventing lines', () => {
    expect(
      createMonacoFoldingRanges({
        response: [
          {
            startLine: 1,
            endLine: 5,
            kind: 'comment'
          },
          {
            startLine: 8,
            endLine: 10,
            kind: 'imports'
          },
          {
            startLine: 12,
            endLine: 14,
            kind: 'region'
          },
          {
            startLine: 18,
            endLine: 20,
            kind: 'unknown'
          },
          {
            startLine: 21
          }
        ],
        foldingRangeKinds: FOLDING_RANGE_KINDS
      })
    ).toEqual([
      {
        start: 2,
        end: 6,
        kind: 1
      },
      {
        start: 9,
        end: 11,
        kind: 2
      },
      {
        start: 13,
        end: 15,
        kind: 3
      },
      {
        start: 19,
        end: 21
      }
    ])

    expect(
      createMonacoFoldingRanges({
        response: null,
        foldingRangeKinds: FOLDING_RANGE_KINDS
      })
    ).toEqual([])
  })

  test('maps LSP document links to Monaco links without inventing targets', () => {
    expect(
      createMonacoDocumentLinks({
        response: [
          {
            range: {
              start: { line: 1, character: 8 },
              end: { line: 1, character: 17 }
            },
            target: 'file:///workspace/dep.typ',
            tooltip: 'dep.typ'
          },
          {
            range: {
              start: { line: 4, character: 7 },
              end: { line: 4, character: 17 }
            },
            target: 'https://typst.app/'
          },
          {
            range: {
              start: { line: 8, character: 0 },
              end: { line: 8, character: 9 }
            }
          },
          {
            target: 'file:///workspace/missing-range.typ'
          }
        ],
        createResource: (uri) => `resource:${uri}`
      })
    ).toEqual({
      links: [
        {
          range: {
            startLineNumber: 2,
            startColumn: 9,
            endLineNumber: 2,
            endColumn: 18
          },
          url: 'resource:file:///workspace/dep.typ',
          tooltip: 'dep.typ'
        },
        {
          range: {
            startLineNumber: 5,
            startColumn: 8,
            endLineNumber: 5,
            endColumn: 18
          },
          url: 'resource:https://typst.app/'
        }
      ]
    })

    expect(createMonacoDocumentLinks({ response: null, createResource: (uri) => uri })).toEqual({
      links: []
    })
  })

  test('maps LSP document highlights to Monaco highlights without inventing ranges', () => {
    expect(
      createMonacoDocumentHighlights({
        response: [
          {
            range: {
              start: { line: 1, character: 2 },
              end: { line: 1, character: 7 }
            },
            kind: 2
          },
          {
            range: {
              start: { line: 4, character: 0 },
              end: { line: 4, character: 5 }
            },
            kind: 3
          },
          {
            range: {
              start: { line: 8, character: 1 },
              end: { line: 8, character: 6 }
            },
            kind: 99
          },
          {
            kind: 1
          }
        ],
        documentHighlightKinds: DOCUMENT_HIGHLIGHT_KINDS
      })
    ).toEqual([
      {
        range: {
          startLineNumber: 2,
          startColumn: 3,
          endLineNumber: 2,
          endColumn: 8
        },
        kind: 2
      },
      {
        range: {
          startLineNumber: 5,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 6
        },
        kind: 3
      },
      {
        range: {
          startLineNumber: 9,
          startColumn: 2,
          endLineNumber: 9,
          endColumn: 7
        },
        kind: 1
      }
    ])

    expect(
      createMonacoDocumentHighlights({
        response: null,
        documentHighlightKinds: DOCUMENT_HIGHLIGHT_KINDS
      })
    ).toEqual([])
  })

  test('maps LSP hover content to Monaco markdown strings', () => {
    expect(
      createMonacoHover({
        response: {
          contents: [
            'plain hover',
            {
              kind: 'markdown',
              value: '`rect` hover'
            }
          ]
        },
        range: undefined
      })
    ).toEqual({
      contents: [
        { value: 'plain hover' },
        { value: '`rect` hover' }
      ]
    })

    expect(createMonacoHover({ response: null, range: undefined })).toBeNull()
  })
})
