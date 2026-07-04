import { describe, expect, test } from 'vitest'

import {
  createMonacoCodeActionList,
  createMonacoCompletionList,
  createMonacoHover
} from './monaco-source-editor-language-features'

describe('Monaco source editor language features', () => {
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
        completionItemKinds: {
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
        }
      ],
      dispose: expect.any(Function)
    })

    expect(createMonacoCodeActionList({ response: null, createResource: (uri) => uri })).toEqual({
      actions: [],
      dispose: expect.any(Function)
    })
  })
})
