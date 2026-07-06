import { describe, expect, test } from 'vitest'

import {
  createMonacoInlayHints,
  getMonacoInlayHintLspItem,
  resolveMonacoInlayHint
} from './monaco-source-editor-inlay-hints'
import {
  createMonacoCodeActionList,
  createMonacoColorPresentations,
  createMonacoCompletionList,
  createMonacoDocumentColors,
  createMonacoDocumentLinks,
  createMonacoDefinitionLinks,
  createMonacoDocumentHighlights,
  createMonacoDocumentSymbols,
  createMonacoFoldingRanges,
  createMonacoHover,
  createMonacoPrepareRename,
  createMonacoReferenceLocations,
  getMonacoCodeActionLspAction,
  getMonacoCompletionLspItem,
  resolveMonacoCodeAction,
  resolveMonacoCompletionSuggestion,
  createMonacoSelectionRanges,
  createMonacoTextEdits,
  createMonacoWorkspaceEdit
} from './monaco-source-editor-language-features'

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

describe('Monaco source editor language features', () => {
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

  test('maps LSP code actions to Monaco actions without inventing unsupported edits', () => {
    expect(
      createMonacoCodeActionList({
        response: [
          {
            title: 'Import rect',
            kind: 'quickfix',
            isPreferred: true,
            command: {
              title: 'Import rect',
              command: 'tinymist.applyCodeAction',
              arguments: [{ id: 'import-rect' }]
            },
            edit: {
              changes: {
                'untitled:///main.typ': [
                  {
                    range: {
                      start: { line: 1, character: 0 },
                      end: { line: 1, character: 0 }
                    },
                    newText: '#import "@preview/example:0.1.0": rect\n'
                  }
                ]
              }
            }
          },
          {
            title: 'Unmapped document change',
            edit: {
              documentChanges: []
            }
          },
          {
            command: 'tinymist.commandOnly',
            title: 'Run command'
          },
          {
            title: 'Resolve later',
            kind: 'quickfix',
            data: {
              resolveId: 'action-1'
            }
          },
          {
            title: 123
          }
        ],
        createResource: (uri) => ({ uri })
      })
    ).toEqual({
      actions: [
        {
          title: 'Import rect',
          kind: 'quickfix',
          isPreferred: true,
          command: {
            id: 'tinymist.applyCodeAction',
            title: 'Import rect',
            arguments: [{ id: 'import-rect' }]
          },
          edit: {
            edits: [
              {
                resource: { uri: 'untitled:///main.typ' },
                textEdit: {
                  range: {
                    startLineNumber: 2,
                    startColumn: 1,
                    endLineNumber: 2,
                    endColumn: 1
                  },
                  text: '#import "@preview/example:0.1.0": rect\n'
                },
                versionId: undefined
              }
            ]
          }
        },
        {
          title: 'Run command',
          command: {
            id: 'tinymist.commandOnly',
            title: 'Run command'
          }
        },
        {
          title: 'Resolve later',
          kind: 'quickfix'
        }
      ],
      dispose: expect.any(Function)
    })

    const unresolvedAction = createMonacoCodeActionList({
      response: [
        {
          title: 'Resolve later',
          data: {
            resolveId: 'action-1'
          }
        }
      ],
      createResource: (uri) => uri
    }).actions[0]

    expect(getMonacoCodeActionLspAction(unresolvedAction)).toEqual({
      title: 'Resolve later',
      data: {
        resolveId: 'action-1'
      }
    })

    expect(
      resolveMonacoCodeAction({
        action: unresolvedAction,
        response: {
          title: 'Resolve later',
          edit: {
            changes: {
              'untitled:///main.typ': [
                {
                  range: {
                    start: { line: 0, character: 0 },
                    end: { line: 0, character: 0 }
                  },
                  newText: '#import "@preview/example:0.1.0": rect\n'
                }
              ]
            }
          }
        },
        createResource: (uri) => uri
      })
    ).toMatchObject({
      title: 'Resolve later',
      edit: {
        edits: [
          {
            resource: 'untitled:///main.typ',
            textEdit: {
              text: '#import "@preview/example:0.1.0": rect\n'
            }
          }
        ]
      }
    })

    expect(createMonacoCodeActionList({ response: null, createResource: (uri) => uri })).toEqual({
      actions: [],
      dispose: expect.any(Function)
    })
  })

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
