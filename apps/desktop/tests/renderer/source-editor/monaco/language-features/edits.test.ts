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

describe('Monaco source editor language features: edits', () => {
  test('maps LSP workspace edits from changes and text document changes without resource operations', () => {
    expect(
      createMonacoWorkspaceEdit({
        edit: {
          changes: {
            'untitled:///main.typ': [
              {
                range: {
                  start: { line: 1, character: 1 },
                  end: { line: 1, character: 6 }
                },
                newText: 'beta'
              }
            ]
          },
          documentChanges: [
            {
              textDocument: {
                uri: 'untitled:///dep.typ',
                version: 3
              },
              edits: [
                {
                  range: {
                    start: { line: 0, character: 5 },
                    end: { line: 0, character: 10 }
                  },
                  newText: 'beta'
                }
              ]
            },
            {
              kind: 'rename',
              oldUri: 'untitled:///dep.typ',
              newUri: 'untitled:///renamed.typ'
            }
          ]
        },
        createResource: (uri) => ({ uri })
      })
    ).toEqual({
      edits: [
        {
          resource: { uri: 'untitled:///main.typ' },
          textEdit: {
            range: {
              startLineNumber: 2,
              startColumn: 2,
              endLineNumber: 2,
              endColumn: 7
            },
            text: 'beta'
          },
          versionId: undefined
        },
        {
          resource: { uri: 'untitled:///dep.typ' },
          textEdit: {
            range: {
              startLineNumber: 1,
              startColumn: 6,
              endLineNumber: 1,
              endColumn: 11
            },
            text: 'beta'
          },
          versionId: undefined
        }
      ]
    })

    expect(
      createMonacoWorkspaceEdit({
        edit: {
          documentChanges: [
            {
              kind: 'rename',
              oldUri: 'untitled:///dep.typ',
              newUri: 'untitled:///renamed.typ'
            }
          ]
        },
        createResource: (uri) => uri
      })
    ).toBeNull()
  })

  test('maps LSP prepareRename ranges to Monaco rename locations', () => {
    expect(
      createMonacoPrepareRename({
        response: {
          range: {
            start: { line: 1, character: 1 },
            end: { line: 1, character: 6 }
          },
          placeholder: 'alpha'
        }
      })
    ).toEqual({
      range: {
        startLineNumber: 2,
        startColumn: 2,
        endLineNumber: 2,
        endColumn: 7
      },
      placeholder: 'alpha'
    })

    expect(
      createMonacoPrepareRename({
        response: {
          start: { line: 0, character: 5 },
          end: { line: 0, character: 9 }
        }
      })
    ).toEqual({
      range: {
        startLineNumber: 1,
        startColumn: 6,
        endLineNumber: 1,
        endColumn: 10
      }
    })

    expect(createMonacoPrepareRename({ response: { defaultBehavior: true } })).toBeNull()
  })

  test('maps LSP text edits to Monaco formatting edits without inventing edits', () => {
    expect(
      createMonacoTextEdits({
        response: [
          {
            range: {
              start: { line: 0, character: 10 },
              end: { line: 0, character: 10 }
            },
            newText: ' '
          },
          {
            range: {
              start: { line: 1, character: 0 },
              end: { line: 1, character: 5 }
            },
            newText: '#beta'
          },
          {
            range: {
              start: { line: 2, character: 0 },
              end: { line: 2, character: 5 }
            }
          }
        ]
      })
    ).toEqual([
      {
        range: {
          startLineNumber: 1,
          startColumn: 11,
          endLineNumber: 1,
          endColumn: 11
        },
        text: ' '
      },
      {
        range: {
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 6
        },
        text: '#beta'
      }
    ])

    expect(createMonacoTextEdits({ response: null })).toEqual([])
  })
})
