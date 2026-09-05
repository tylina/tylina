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

describe('Monaco source editor language features: completion', () => {
  test('maps LSP completion lists to Monaco suggestions without inventing items', () => {
    const range = {
      startLineNumber: 2,
      startColumn: 2,
      endLineNumber: 2,
      endColumn: 6
    }

    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'rect',
              kind: 3,
              detail: 'function',
              documentation: {
                kind: 'markdown',
                value: '**rect**'
              },
              insertText: 'rect($0)',
              sortText: '001'
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'rect',
          kind: 2,
          insertText: 'rect($0)',
          range,
          detail: 'function',
          documentation: {
            value: '**rect**'
          },
          sortText: '001'
        }
      ]
    })
  })

  test('uses LSP completion textEdit range and newText when Tinymist provides an exact edit', () => {
    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'align',
              kind: 3,
              textEdit: {
                range: {
                  start: { line: 4, character: 1 },
                  end: { line: 4, character: 4 }
                },
                newText: 'align(center)[$0]'
              }
            }
          ]
        },
        range: {
          startLineNumber: 5,
          startColumn: 8,
          endLineNumber: 5,
          endColumn: 11
        },
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'align',
          kind: 2,
          insertText: 'align(center)[$0]',
          range: {
            startLineNumber: 5,
            startColumn: 2,
            endLineNumber: 5,
            endColumn: 5
          }
        }
      ]
    })
  })

  test('maps LSP completion insert/replace textEdit ranges to Monaco completion ranges', () => {
    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'underbrace',
              kind: 3,
              textEdit: {
                insert: {
                  start: { line: 4, character: 2 },
                  end: { line: 4, character: 5 }
                },
                replace: {
                  start: { line: 4, character: 2 },
                  end: { line: 4, character: 12 }
                },
                newText: 'underbrace(${1:sum})'
              }
            }
          ]
        },
        range: {
          startLineNumber: 5,
          startColumn: 9,
          endLineNumber: 5,
          endColumn: 9
        },
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'underbrace',
          kind: 2,
          insertText: 'underbrace(${1:sum})',
          range: {
            insert: {
              startLineNumber: 5,
              startColumn: 3,
              endLineNumber: 5,
              endColumn: 6
            },
            replace: {
              startLineNumber: 5,
              startColumn: 3,
              endLineNumber: 5,
              endColumn: 13
            }
          }
        }
      ]
    })
  })

  test('maps LSP completion labelDetails to Monaco structured labels', () => {
    const range = {
      startLineNumber: 3,
      startColumn: 2,
      endLineNumber: 3,
      endColumn: 2
    }
    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'pagebreak',
              kind: 3,
              labelDetails: {
                detail: '(weak: bool)',
                description: 'pagebreak'
              }
            },
            {
              label: 'rect',
              kind: 3,
              labelDetails: {
                detail: 123,
                description: false
              }
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: {
            label: 'pagebreak',
            detail: '(weak: bool)',
            description: 'pagebreak'
          },
          kind: 2,
          insertText: 'pagebreak',
          range
        },
        {
          label: 'rect',
          kind: 2,
          insertText: 'rect',
          range
        }
      ]
    })
  })

  test('maps LSP snippet completion items only when Monaco snippet rules are provided', () => {
    const range = {
      startLineNumber: 1,
      startColumn: 2,
      endLineNumber: 1,
      endColumn: 5
    }
    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'figure',
              kind: 15,
              insertText: 'figure($1, caption: [$2])',
              insertTextFormat: 2
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS,
        completionItemInsertTextRules: {
          insertAsSnippet: 4
        }
      })
    ).toEqual({
      suggestions: [
        {
          label: 'figure',
          kind: 6,
          insertText: 'figure($1, caption: [$2])',
          insertTextRules: 4,
          range
        }
      ]
    })

    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'figure',
              kind: 15,
              insertText: 'figure($1, caption: [$2])',
              insertTextFormat: 2
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS
      }).suggestions[0]
    ).not.toHaveProperty('insertTextRules')
  })

  test('maps LSP completion additionalTextEdits to Monaco text edits', () => {
    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'imported-symbol',
              kind: 6,
              insertText: 'imported-symbol',
              additionalTextEdits: [
                {
                  range: {
                    start: { line: 0, character: 0 },
                    end: { line: 0, character: 0 }
                  },
                  newText: '#import "dep.typ": imported-symbol\n'
                },
                {
                  range: {
                    start: { line: 2, character: 0 },
                    end: { line: 2, character: 1 }
                  }
                }
              ]
            }
          ]
        },
        range: {
          startLineNumber: 4,
          startColumn: 2,
          endLineNumber: 4,
          endColumn: 7
        },
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'imported-symbol',
          kind: 4,
          insertText: 'imported-symbol',
          range: {
            startLineNumber: 4,
            startColumn: 2,
            endLineNumber: 4,
            endColumn: 7
          },
          additionalTextEdits: [
            {
              range: {
                startLineNumber: 1,
                startColumn: 1,
                endLineNumber: 1,
                endColumn: 1
              },
              text: '#import "dep.typ": imported-symbol\n'
            }
          ]
        }
      ]
    })
  })

  test('maps LSP completion commit characters to Monaco suggestions', () => {
    const range = {
      startLineNumber: 3,
      startColumn: 4,
      endLineNumber: 3,
      endColumn: 7
    }

    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'alpha',
              kind: 6,
              commitCharacters: ['.', ')', 1, '']
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'alpha',
          kind: 4,
          insertText: 'alpha',
          range,
          commitCharacters: ['.', ')']
        }
      ]
    })
  })

  test('keeps original LSP completion items for later resolve without exposing metadata', () => {
    const lspItem = {
      label: 'alpha',
      data: {
        requestId: 'completion-1'
      }
    }
    const list = createMonacoCompletionList({
      response: {
        items: [lspItem]
      },
      range: {
        startLineNumber: 3,
        startColumn: 4,
        endLineNumber: 3,
        endColumn: 7
      },
      completionItemKinds: COMPLETION_ITEM_KINDS
    })

    expect(getMonacoCompletionLspItem(list.suggestions[0])).toBe(lspItem)
    expect(Object.keys(list.suggestions[0])).not.toContain('__sourceEditorLspCompletionItem')
  })

  test('merges resolved LSP completion fields into the existing Monaco suggestion', () => {
    const list = createMonacoCompletionList({
      response: {
        items: [
          {
            label: 'alpha',
            insertText: 'alpha'
          }
        ]
      },
      range: {
        startLineNumber: 3,
        startColumn: 4,
        endLineNumber: 3,
        endColumn: 7
      },
      completionItemKinds: COMPLETION_ITEM_KINDS
    })
    const suggestion = list.suggestions[0]

    expect(
      resolveMonacoCompletionSuggestion({
        suggestion,
        response: {
          label: 'alpha',
          detail: 'math symbol',
          documentation: {
            kind: 'markdown',
            value: '**alpha**'
          },
          additionalTextEdits: [
            {
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 0 }
              },
              newText: '#let alpha = 1\n'
            }
          ]
        },
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      label: 'alpha',
      kind: 1,
      insertText: 'alpha',
      range: {
        startLineNumber: 3,
        startColumn: 4,
        endLineNumber: 3,
        endColumn: 7
      },
      detail: 'math symbol',
      documentation: {
        value: '**alpha**'
      },
      additionalTextEdits: [
        {
          range: {
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: 1,
            endColumn: 1
          },
          text: '#let alpha = 1\n'
        }
      ]
    })
    expect(suggestion.range).toEqual({
      startLineNumber: 3,
      startColumn: 4,
      endLineNumber: 3,
      endColumn: 7
    })
  })

  test('maps LSP completion commands to Monaco suggestion commands', () => {
    const range = {
      startLineNumber: 2,
      startColumn: 4,
      endLineNumber: 2,
      endColumn: 8
    }

    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'underbrace',
              kind: 3,
              command: {
                title: '',
                command: 'tinymist.triggerSuggestAndParameterHints',
                arguments: [{ triggerCharacter: '(' }]
              }
            },
            {
              label: 'bad-command',
              kind: 3,
              command: {
                title: 'Bad command'
              }
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'underbrace',
          kind: 2,
          insertText: 'underbrace',
          range,
          command: {
            id: 'tinymist.triggerSuggestAndParameterHints',
            title: '',
            arguments: [{ triggerCharacter: '(' }]
          }
        },
        {
          label: 'bad-command',
          kind: 2,
          insertText: 'bad-command',
          range
        }
      ]
    })
  })

  test('does not let narrow LSP completion filter text hide label-matched items', () => {
    const range = {
      startLineNumber: 1,
      startColumn: 3,
      endLineNumber: 1,
      endColumn: 5
    }

    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'alpha',
              kind: 3,
              insertText: 'alpha',
              filterText: 'α'
            },
            {
              label: 'citation-key',
              kind: 18,
              insertText: 'citation-key',
              filterText: 'citation-key'
            }
          ]
        },
        range,
        completionItemKinds: COMPLETION_ITEM_KINDS
      })
    ).toEqual({
      suggestions: [
        {
          label: 'alpha',
          kind: 2,
          insertText: 'alpha',
          range
        },
        {
          label: 'citation-key',
          kind: 8,
          insertText: 'citation-key',
          range,
          filterText: 'citation-key'
        }
      ]
    })
  })
})
