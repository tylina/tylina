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

describe('Monaco source editor language features: navigation symbols', () => {
  test('maps LSP definition locations to Monaco links without inventing targets', () => {
    expect(
      createMonacoDefinitionLinks({
        response: [
          {
            targetUri: 'untitled:///dep.typ',
            targetRange: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: 18 }
            },
            targetSelectionRange: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 10 }
            },
            originSelectionRange: {
              start: { line: 3, character: 1 },
              end: { line: 3, character: 6 }
            }
          },
          {
            uri: 'untitled:///main.typ',
            range: {
              start: { line: 2, character: 0 },
              end: { line: 2, character: 5 }
            }
          },
          {
            targetUri: 123
          }
        ],
        createResource: (uri) => ({ uri })
      })
    ).toEqual([
      {
        uri: { uri: 'untitled:///dep.typ' },
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 19
        },
        targetSelectionRange: {
          startLineNumber: 1,
          startColumn: 6,
          endLineNumber: 1,
          endColumn: 11
        },
        originSelectionRange: {
          startLineNumber: 4,
          startColumn: 2,
          endLineNumber: 4,
          endColumn: 7
        }
      },
      {
        uri: { uri: 'untitled:///main.typ' },
        range: {
          startLineNumber: 3,
          startColumn: 1,
          endLineNumber: 3,
          endColumn: 6
        }
      }
    ])

    expect(createMonacoDefinitionLinks({ response: null, createResource: (uri) => uri })).toEqual(
      []
    )
  })

  test('maps LSP references to Monaco locations without inventing targets', () => {
    expect(
      createMonacoReferenceLocations({
        response: [
          {
            uri: 'untitled:///main.typ',
            range: {
              start: { line: 4, character: 1 },
              end: { line: 4, character: 6 }
            }
          },
          {
            uri: 'untitled:///dep.typ',
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 6 }
            }
          },
          {
            uri: 123
          }
        ],
        createResource: (uri) => ({ uri })
      })
    ).toEqual([
      {
        uri: { uri: 'untitled:///main.typ' },
        range: {
          startLineNumber: 5,
          startColumn: 2,
          endLineNumber: 5,
          endColumn: 7
        }
      },
      {
        uri: { uri: 'untitled:///dep.typ' },
        range: {
          startLineNumber: 2,
          startColumn: 2,
          endLineNumber: 2,
          endColumn: 7
        }
      }
    ])

    expect(createMonacoReferenceLocations({ response: null, createResource: (uri) => uri })).toEqual(
      []
    )
  })

  test('maps nested LSP document symbols to Monaco document symbols without inventing ranges', () => {
    expect(
      createMonacoDocumentSymbols({
        response: [
          {
            name: '中文 Main',
            detail: 'heading',
            kind: 5,
            tags: [1],
            range: {
              start: { line: 2, character: 0 },
              end: { line: 2, character: 20 }
            },
            selectionRange: {
              start: { line: 2, character: 2 },
              end: { line: 2, character: 9 }
            },
            children: [
              {
                name: 'alpha',
                kind: 13,
                range: {
                  start: { line: 4, character: 1 },
                  end: { line: 4, character: 6 }
                },
                selectionRange: {
                  start: { line: 4, character: 1 },
                  end: { line: 4, character: 6 }
                }
              }
            ]
          },
          {
            name: 123
          }
        ]
      })
    ).toEqual([
      {
        name: '中文 Main',
        detail: 'heading',
        kind: 4,
        tags: [1],
        range: {
          startLineNumber: 3,
          startColumn: 1,
          endLineNumber: 3,
          endColumn: 21
        },
        selectionRange: {
          startLineNumber: 3,
          startColumn: 3,
          endLineNumber: 3,
          endColumn: 10
        },
        children: [
          {
            name: 'alpha',
            detail: '',
            kind: 12,
            tags: [],
            range: {
              startLineNumber: 5,
              startColumn: 2,
              endLineNumber: 5,
              endColumn: 7
            },
            selectionRange: {
              startLineNumber: 5,
              startColumn: 2,
              endLineNumber: 5,
              endColumn: 7
            }
          }
        ]
      }
    ])

    expect(createMonacoDocumentSymbols({ response: null })).toEqual([])
  })

  test('maps LSP selection ranges to Monaco selection range chains without inventing ranges', () => {
    expect(
      createMonacoSelectionRanges({
        response: [
          {
            range: {
              start: { line: 2, character: 5 },
              end: { line: 2, character: 9 }
            },
            parent: {
              range: {
                start: { line: 2, character: 2 },
                end: { line: 2, character: 18 }
              }
            }
          },
          {
            range: {
              start: { line: 4, character: 1 },
              end: { line: 4, character: 6 }
            },
            parent: {
              missingRange: true
            }
          },
          {
            parent: {
              range: {
                start: { line: 6, character: 0 },
                end: { line: 6, character: 8 }
              }
            }
          }
        ]
      })
    ).toEqual([
      [
        {
          range: {
            startLineNumber: 3,
            startColumn: 6,
            endLineNumber: 3,
            endColumn: 10
          }
        },
        {
          range: {
            startLineNumber: 3,
            startColumn: 3,
            endLineNumber: 3,
            endColumn: 19
          }
        }
      ],
      [
        {
          range: {
            startLineNumber: 5,
            startColumn: 2,
            endLineNumber: 5,
            endColumn: 7
          }
        }
      ],
      []
    ])

    expect(createMonacoSelectionRanges({ response: null })).toEqual([])
  })
})
