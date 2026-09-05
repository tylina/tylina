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

describe('Monaco source editor language features: inlay hints', () => {
  test('maps LSP inlay hints to Monaco inlay hints without inventing labels', () => {
    const hints = createMonacoInlayHints({
      response: [
        {
          position: { line: 1, character: 3 },
          label: 'x:',
          kind: 2,
          paddingRight: true
        },
        {
          position: { line: 1, character: 6 },
          label: 'value:',
          kind: 1,
          paddingLeft: true,
          tooltip: {
            kind: 'markdown',
            value: 'Parameter hint'
          },
          textEdits: [
            {
              range: {
                start: { line: 1, character: 6 },
                end: { line: 1, character: 7 }
              },
              newText: '2'
            }
          ]
        },
        {
          position: { line: 2, character: 0 },
          label: [
            {
              value: 'open',
              tooltip: 'Open definition',
              command: {
                command: 'tylina.open',
                title: 'Open'
              },
              location: {
                uri: 'file:///workspace/dep.typ',
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 5 }
                }
              }
            }
          ],
          kind: 99
        },
        {
          position: { line: 3, character: 0 }
        }
      ],
      inlayHintKinds: INLAY_HINT_KINDS,
      createResource: (uri) => uri
    })

    expect(hints.hints).toEqual([
      {
        position: {
          lineNumber: 2,
          column: 4
        },
        label: 'x:',
        kind: 2,
        paddingRight: true
      },
      {
        position: {
          lineNumber: 2,
          column: 7
        },
        label: 'value:',
        kind: 1,
        paddingLeft: true,
        tooltip: {
          value: 'Parameter hint'
        },
        textEdits: [
          {
            range: {
              startLineNumber: 2,
              startColumn: 7,
              endLineNumber: 2,
              endColumn: 8
            },
            text: '2'
          }
        ]
      },
      {
        position: {
          lineNumber: 3,
          column: 1
        },
        label: [
          {
            label: 'open',
            tooltip: {
              value: 'Open definition'
            },
            command: {
              id: 'tylina.open',
              title: 'Open'
            },
            location: {
              uri: 'file:///workspace/dep.typ',
              range: {
                startLineNumber: 1,
                startColumn: 1,
                endLineNumber: 1,
                endColumn: 6
              }
            }
          }
        ]
      }
    ])
    expect(hints.dispose).toBeTypeOf('function')

    expect(
      createMonacoInlayHints({
        response: null,
        inlayHintKinds: INLAY_HINT_KINDS,
        createResource: (uri) => uri
      }).hints
    ).toEqual([])
  })

  test('keeps previous real inlay hints available for stale-while-revalidate fallback', () => {
    const cache = createMonacoInlayHintCache<number, string>()
    const list = createMonacoInlayHints({
      response: [
        {
          position: { line: 1, character: 3 },
          label: 'x:',
          kind: 2
        },
        {
          position: { line: 4, character: 0 },
          label: 'outside'
        }
      ],
      inlayHintKinds: INLAY_HINT_KINDS,
      createResource: (uri) => uri
    })

    cache.remember({
      key: {
        uri: 'untitled:///main.typ',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 1
        }
      },
      list
    })

    expect(
      cache.restore({
        uri: 'untitled:///main.typ',
        range: {
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 10
        }
      })?.hints
    ).toEqual([
      {
        position: { lineNumber: 2, column: 4 },
        label: 'x:',
        kind: 2
      }
    ])
    expect(
      cache.restore({
        uri: 'untitled:///other.typ',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 1
        }
      })
    ).toBeNull()
    expect(
      cache.restore({
        uri: 'untitled:///main.typ',
        scope: 'different-lens-range',
        range: {
          startLineNumber: 2,
          startColumn: 1,
          endLineNumber: 2,
          endColumn: 10
        }
      })
    ).toBeNull()

    cache.remember({
      key: {
        uri: 'untitled:///main.typ',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 1
        }
      },
      list: createMonacoInlayHints({
        response: [],
        inlayHintKinds: INLAY_HINT_KINDS,
        createResource: (uri) => uri
      })
    })
    expect(
      cache.restore({
        uri: 'untitled:///main.typ',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 5,
          endColumn: 1
        }
      })?.hints
    ).toEqual([])
  })

  test('keeps the original LSP inlay hint for resolve and merges resolved fields', () => {
    const hints = createMonacoInlayHints({
      response: [
        {
          position: { line: 0, character: 3 },
          label: 'x:',
          kind: 2,
          data: {
            resolveId: 'hint-1'
          }
        }
      ],
      inlayHintKinds: INLAY_HINT_KINDS,
      createResource: (uri) => uri
    })
    const hint = hints.hints[0]

    expect(getMonacoInlayHintLspItem(hint)).toEqual({
      position: { line: 0, character: 3 },
      label: 'x:',
      kind: 2,
      data: {
        resolveId: 'hint-1'
      }
    })

    expect(
      resolveMonacoInlayHint({
        hint,
        response: {
          position: { line: 0, character: 3 },
          label: 'resolved x:',
          kind: 2,
          tooltip: 'Resolved tooltip',
          paddingLeft: true
        },
        inlayHintKinds: INLAY_HINT_KINDS,
        createResource: (uri) => uri
      })
    ).toMatchObject({
      position: { lineNumber: 1, column: 4 },
      label: 'resolved x:',
      tooltip: { value: 'Resolved tooltip' },
      paddingLeft: true
    })
  })
})
