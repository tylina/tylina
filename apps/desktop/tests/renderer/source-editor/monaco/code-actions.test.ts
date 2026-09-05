import { describe, expect, test } from 'vitest'

import {
  createMonacoCodeActionList,
  getMonacoCodeActionLspAction,
  resolveMonacoCodeAction
} from '../../../../../../packages/editor/src/source-editor/monaco/code-actions'

describe('Monaco source editor code actions', () => {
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
})
