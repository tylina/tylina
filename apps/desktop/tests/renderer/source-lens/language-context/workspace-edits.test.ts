import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'
import {
  createSourceLensLanguageContext,
  localizeSourceLensCodeActionsResponse,
  localizeSourceLensColorPresentationsResponse,
  localizeSourceLensCompletionResponse,
  localizeSourceLensDiagnosticMarkers,
  localizeSourceLensDocumentColorsResponse,
  localizeSourceLensDocumentHighlightsResponse,
  localizeSourceLensDocumentLinksResponse,
  localizeSourceLensInlayHintsResponse,
  localizeSourceLensSemanticTokensResponse,
  localizeSourceLensSelectionRangesResponse,
  localizeSourceLensTextEditsResponse
} from '../../../../../../packages/editor/src/source-lens/language-context'

describe('source lens language context workspace edits', () => {
  test('localizes formatting text edits from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x=1\n#rect( fill: blue )\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect( fill: blue )'
    const replaceStart = document.text.indexOf(value)
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + value.length },
      value,
      selection: { start: value.length, end: value.length },
      version: 4
    })

    expect(
      localizeSourceLensTextEditsResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: 0 },
              end: { line: 1, character: value.length }
            },
            newText: '#rect(fill: blue)'
          },
          {
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: '#let x=1'.length }
            },
            newText: '#let x = 1'
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: value.length }
        },
        newText: '#rect(fill: blue)'
      }
    ])
  })

  test('localizes code action workspace edits into the lens model only', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x=1\n#rect( fill: blue )\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect( fill: blue )'
    const replaceStart = document.text.indexOf(value)
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + value.length },
      value,
      selection: { start: value.indexOf('blue'), end: value.indexOf('blue') + 'blue'.length },
      version: 5
    })

    expect(
      localizeSourceLensCodeActionsResponse({
        context,
        lensUri: 'inmemory://tylina/source-lens/5.typ',
        response: [
          {
            title: 'Normalize color',
            kind: 'quickfix',
            command: {
              title: 'Run unsafe command',
              command: 'tinymist.applyCodeAction',
              arguments: [{ id: 'normalize-color' }]
            },
            edit: {
              changes: {
                [context.document.uri]: [
                  {
                    range: {
                      start: { line: 1, character: value.indexOf('blue') },
                      end: { line: 1, character: value.indexOf('blue') + 'blue'.length }
                    },
                    newText: 'rgb("#0000ff")'
                  },
                  {
                    range: {
                      start: { line: 0, character: 0 },
                      end: { line: 0, character: '#let x=1'.length }
                    },
                    newText: '#let x = 1'
                  }
                ],
                'untitled:///other.typ': [
                  {
                    range: {
                      start: { line: 0, character: 0 },
                      end: { line: 0, character: 0 }
                    },
                    newText: '#let y = 1\n'
                  }
                ]
              },
              documentChanges: [
                {
                  textDocument: {
                    uri: context.document.uri,
                    version: 5
                  },
                  edits: [
                    {
                      range: {
                        start: { line: 1, character: value.indexOf('#rect') },
                        end: { line: 1, character: value.indexOf('#rect') + '#rect'.length }
                      },
                      newText: '#box'
                    }
                  ]
                },
                {
                  textDocument: {
                    uri: 'untitled:///other.typ'
                  },
                  edits: [
                    {
                      range: {
                        start: { line: 0, character: 0 },
                        end: { line: 0, character: 0 }
                      },
                      newText: '#let z = 1\n'
                    }
                  ]
                }
              ]
            }
          },
          {
            title: 'Command only',
            command: {
              title: 'Command only',
              command: 'tinymist.commandOnly'
            }
          },
          {
            title: 'Resolve later',
            kind: 'quickfix',
            data: {
              resolveId: 'action-1'
            }
          },
          {
            title: 'Outside only',
            edit: {
              changes: {
                [context.document.uri]: [
                  {
                    range: {
                      start: { line: 0, character: 0 },
                      end: { line: 0, character: '#let x=1'.length }
                    },
                    newText: '#let x = 1'
                  }
                ]
              }
            }
          }
        ]
      })
    ).toEqual([
      {
        title: 'Normalize color',
        kind: 'quickfix',
        edit: {
          changes: {
            'inmemory://tylina/source-lens/5.typ': [
              {
                range: {
                  start: { line: 0, character: value.indexOf('blue') },
                  end: { line: 0, character: value.indexOf('blue') + 'blue'.length }
                },
                newText: 'rgb("#0000ff")'
              }
            ]
          },
          documentChanges: [
            {
              textDocument: {
                uri: 'inmemory://tylina/source-lens/5.typ',
                version: 5
              },
              edits: [
                {
                  range: {
                    start: { line: 0, character: value.indexOf('#rect') },
                    end: { line: 0, character: value.indexOf('#rect') + '#rect'.length }
                  },
                  newText: '#box'
                }
              ]
            }
          ]
        }
      },
      {
        title: 'Resolve later',
        kind: 'quickfix',
        data: {
          resolveId: 'action-1'
        }
      }
    ])
  })

  test('localizes selection range parent chains and truncates outside parents', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x = 1\n#rect([Text])\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect([Text])'
    const replaceStart = document.text.indexOf(value)
    const textStart = value.indexOf('Text')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + value.length },
      value,
      selection: { start: textStart, end: textStart },
      version: 6
    })

    expect(
      localizeSourceLensSelectionRangesResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: textStart },
              end: { line: 1, character: textStart + 'Text'.length }
            },
            parent: {
              range: {
                start: { line: 1, character: 0 },
                end: { line: 1, character: value.length }
              },
              parent: {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 1, character: value.length }
                }
              }
            }
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: textStart },
          end: { line: 0, character: textStart + 'Text'.length }
        },
        parent: {
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: value.length }
          }
        }
      }
    ])
  })
})
