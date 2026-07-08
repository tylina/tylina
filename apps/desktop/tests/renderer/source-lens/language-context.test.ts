import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument } from '../../../src/renderer/src/source-editor/model'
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
} from '../../../src/renderer/src/source-lens/language-context'

describe('source lens language context', () => {
  test('maps lens-local selection into a full draft Typst document for Tinymist', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Title\nBefore $ x $ after\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ x $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ x $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 9
    })

    expect(context.document).toEqual({
      ...document,
      version: 9,
      text: '= Title\nBefore $ al $ after\n'
    })
    expect(context.sourceSelection).toEqual({
      start: replaceStart + '$ al'.length,
      end: replaceStart + '$ al'.length
    })
    expect(context.toSourceSelection({ start: 2, end: 4 })).toEqual({
      start: replaceStart + 2,
      end: replaceStart + 4
    })
  })

  test('keeps preserved lens affixes out of local Tinymist range mapping', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x = 0\n== 标题\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: 0, end: '#let x = 0\n'.length },
      value: '#let x = 1',
      replacementSuffix: '\n',
      selection: { start: '#let x = 1'.length, end: '#let x = 1'.length },
      version: 2
    })

    expect(context.document.text).toBe('#let x = 1\n== 标题\n')
    expect(context.sourceSelection).toEqual({
      start: '#let x = 1'.length,
      end: '#let x = 1'.length
    })
    expect(
      context.toLocalSelection({
        start: '#let x = 1'.length,
        end: '#let x = 1\n'.length
      })
    ).toBeNull()
    expect(context.toSourceSelection({ start: 0, end: '#let'.length })).toEqual({
      start: 0,
      end: '#let'.length
    })
  })

  test('maps Tinymist source ranges back into lens-local ranges only inside the draft span', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ alpha $',
      selection: { start: '$ alpha'.length, end: '$ alpha'.length },
      version: 2
    })

    expect(
      context.toLocalSelection({
        start: replaceStart + '$ '.length,
        end: replaceStart + '$ alpha'.length
      })
    ).toEqual({ start: '$ '.length, end: '$ alpha'.length })
    expect(context.toLocalSelection({ start: 0, end: 4 })).toBeNull()
    expect(
      context.toLocalSelection({
        start: replaceStart + '$ alpha $'.length - 1,
        end: replaceStart + '$ alpha $'.length + 1
      })
    ).toBeNull()
  })

  test('keeps offsets stable across CJK and emoji inside the lens value', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '前缀 #strong[旧] 后缀\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#strong')
    const value = '#strong[中文😀text]'
    const localStart = value.indexOf('😀')
    const localEnd = localStart + '😀'.length
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + '#strong[旧]'.length
      },
      value,
      selection: { start: localStart, end: localEnd },
      version: 4
    })

    expect(context.sourceSelection).toEqual({
      start: replaceStart + localStart,
      end: replaceStart + localEnd
    })
    expect(
      context.toLocalSelection({
        start: replaceStart + localStart,
        end: replaceStart + localEnd
      })
    ).toEqual({ start: localStart, end: localEnd })
  })

  test('localizes completion text edits from the full draft document into the lens value', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    const localized = localizeSourceLensCompletionResponse({
      context,
      response: {
        isIncomplete: false,
        items: [
          {
            label: 'alpha',
            textEdit: {
              newText: 'alpha',
              range: {
                start: { line: 1, character: 2 },
                end: { line: 1, character: 4 }
              }
            }
          }
        ]
      }
    })

    expect(localized).toEqual({
      isIncomplete: false,
      items: [
        {
          label: 'alpha',
          textEdit: {
            newText: 'alpha',
            range: {
              start: { line: 0, character: 2 },
              end: { line: 0, character: 4 }
            }
          }
        }
      ]
    })
  })

  test('keeps completion additional text edits that stay inside the lens range', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    const localized = localizeSourceLensCompletionResponse({
      context,
      response: [
        {
          label: 'alpha',
          textEdit: {
            newText: 'alpha',
            range: {
              start: { line: 1, character: 2 },
              end: { line: 1, character: 4 }
            }
          },
          additionalTextEdits: [
            {
              newText: 'vec.',
              range: {
                start: { line: 1, character: 2 },
                end: { line: 1, character: 2 }
              }
            }
          ]
        }
      ]
    })

    expect(localized).toEqual([
      {
        label: 'alpha',
        textEdit: {
          newText: 'alpha',
          range: {
            start: { line: 0, character: 2 },
            end: { line: 0, character: 4 }
          }
        },
        additionalTextEdits: [
          {
            newText: 'vec.',
            range: {
              start: { line: 0, character: 2 },
              end: { line: 0, character: 2 }
            }
          }
        ]
      }
    ])
  })

  test('drops completion edits outside the lens range instead of applying them to the local model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    const localized = localizeSourceLensCompletionResponse({
      context,
      response: [
        {
          label: 'alpha',
          textEdit: {
            newText: '#let alpha = 2',
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: '#let alpha = 1'.length }
            }
          },
          additionalTextEdits: [
            {
              newText: '#let beta = 1\n',
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 0 }
              }
            }
          ]
        }
      ]
    })

    expect(localized).toEqual([
      {
        label: 'alpha'
      }
    ])
  })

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

  test('localizes diagnostics from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    expect(
      localizeSourceLensDiagnosticMarkers({
        context,
        lensUri: 'inmemory://tylina/source-lens/1.typ',
        markers: [
          {
            uri: context.document.uri,
            sourceSelection: {
              start: replaceStart + 2,
              end: replaceStart + 4
            },
            severity: 'error',
            message: 'Unknown variable',
            source: 'tinymist',
            code: 'E001'
          },
          {
            uri: context.document.uri,
            sourceSelection: {
              start: 0,
              end: 4
            },
            severity: 'warning',
            message: 'Outside lens'
          },
          {
            uri: 'untitled:///other.typ',
            sourceSelection: {
              start: replaceStart + 2,
              end: replaceStart + 4
            },
            severity: 'hint',
            message: 'Wrong file'
          }
        ]
      })
    ).toEqual([
      {
        uri: 'inmemory://tylina/source-lens/1.typ',
        sourceSelection: { start: 2, end: 4 },
        severity: 'error',
        message: 'Unknown variable',
        source: 'tinymist',
        code: 'E001'
      }
    ])
  })

  test('localizes semantic tokens from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n$ al $\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('$ al $')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '$ al $'.length },
      value: '$ al $',
      selection: { start: '$ al'.length, end: '$ al'.length },
      version: 3
    })

    expect(
      localizeSourceLensSemanticTokensResponse({
        context,
        response: {
          resultId: 'full-draft-result',
          data: [
            0, 0, 4, 2, 0,
            1, 2, 2, 5, 0
          ]
        }
      })
    ).toEqual({
      resultId: 'full-draft-result',
      data: [0, 2, 2, 5, 0]
    })
  })

  test('localizes inlay hints from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let f(x) = x\n#f(1)\nAfter\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#f(1)')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '#f(1)'.length },
      value: '#f(1)',
      selection: { start: '#f('.length, end: '#f('.length },
      version: 3
    })

    expect(
      localizeSourceLensInlayHintsResponse({
        context,
        response: [
          {
            position: { line: 1, character: 3 },
            label: [
              {
                value: 'x:',
                tooltip: 'parameter',
                location: {
                  uri: context.document.uri,
                  range: {
                    start: { line: 1, character: 0 },
                    end: { line: 1, character: 2 }
                  }
                }
              },
              {
                value: 'outer',
                location: {
                  uri: context.document.uri,
                  range: {
                    start: { line: 0, character: 5 },
                    end: { line: 0, character: 6 }
                  }
                }
              }
            ],
            kind: 2,
            tooltip: 'parameter x',
            textEdits: [
              {
                range: {
                  start: { line: 1, character: 3 },
                  end: { line: 1, character: 3 }
                },
                newText: 'x: '
              },
              {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 0 }
                },
                newText: '#let y = 1\n'
              }
            ],
            paddingRight: true
          },
          {
            position: { line: 0, character: 5 },
            label: 'outside'
          }
        ]
      })
    ).toEqual([
      {
        position: { line: 0, character: 3 },
        label: [
          {
            value: 'x:',
            tooltip: 'parameter',
            location: {
              uri: context.document.uri,
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 2 }
              }
            }
          },
          {
            value: 'outer'
          }
        ],
        kind: 2,
        tooltip: 'parameter x',
        textEdits: [
          {
            range: {
              start: { line: 0, character: 3 },
              end: { line: 0, character: 3 }
            },
            newText: 'x: '
          }
        ],
        paddingRight: true
      }
    ])
  })

  test('localizes document highlights from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let x = 1\n#x + #x\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#x + #x')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: { start: replaceStart, end: replaceStart + '#x + #x'.length },
      value: '#x + #x',
      selection: { start: 1, end: 2 },
      version: 3
    })

    expect(
      localizeSourceLensDocumentHighlightsResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 2 }
            },
            kind: 2
          },
          {
            range: {
              start: { line: 1, character: 6 },
              end: { line: 1, character: 7 }
            },
            kind: 2
          },
          {
            range: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 6 }
            },
            kind: 3
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 2 }
        },
        kind: 2
      },
      {
        range: {
          start: { line: 0, character: 6 },
          end: { line: 0, character: 7 }
        },
        kind: 2
      }
    ])
  })

  test('localizes document links from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": alpha\n#read("data.txt")\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const replaceStart = document.text.indexOf('#read')
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + '#read("data.txt")'.length
      },
      value: '#read("data.txt")',
      selection: { start: '#read("'.length, end: '#read("'.length },
      version: 3
    })

    expect(
      localizeSourceLensDocumentLinksResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: '#read("'.length },
              end: { line: 1, character: '#read("data.txt'.length }
            },
            target: 'file:///untitled/data.txt',
            tooltip: 'Open data.txt'
          },
          {
            range: {
              start: { line: 0, character: '#import "'.length },
              end: { line: 0, character: '#import "dep.typ'.length }
            },
            target: 'file:///untitled/dep.typ'
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: '#read("'.length },
          end: { line: 0, character: '#read("data.txt'.length }
        },
        target: 'file:///untitled/data.txt',
        tooltip: 'Open data.txt'
      }
    ])
  })

  test('localizes document colors from the full draft document into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#set text(red)\n#rect(fill: rgb("#dbeafe"))\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect(fill: rgb("#dbeafe"))'
    const replaceStart = document.text.indexOf(value)
    const colorStart = '#rect(fill: rgb("'.length
    const colorEnd = '#rect(fill: rgb("#dbeafe'.length
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + value.length
      },
      value,
      selection: { start: colorStart, end: colorEnd },
      version: 3
    })

    expect(
      localizeSourceLensDocumentColorsResponse({
        context,
        response: [
          {
            range: {
              start: { line: 1, character: colorStart },
              end: { line: 1, character: colorEnd }
            },
            color: { red: 0.86, green: 0.92, blue: 0.99, alpha: 1 }
          },
          {
            range: {
              start: { line: 0, character: '#set text('.length },
              end: { line: 0, character: '#set text(red'.length }
            },
            color: { red: 1, green: 0, blue: 0, alpha: 1 }
          }
        ]
      })
    ).toEqual([
      {
        range: {
          start: { line: 0, character: colorStart },
          end: { line: 0, character: colorEnd }
        },
        color: { red: 0.86, green: 0.92, blue: 0.99, alpha: 1 }
      }
    ])
  })

  test('localizes color presentation edits into the lens model', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#set text(red)\n#rect(fill: rgb("#dbeafe"))\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const value = '#rect(fill: rgb("#dbeafe"))'
    const replaceStart = document.text.indexOf(value)
    const colorStart = '#rect(fill: '.length
    const colorEnd = '#rect(fill: rgb("#dbeafe")'.length
    const context = createSourceLensLanguageContext({
      document,
      replaceRange: {
        start: replaceStart,
        end: replaceStart + value.length
      },
      value,
      selection: { start: colorStart, end: colorEnd },
      version: 3
    })

    expect(
      localizeSourceLensColorPresentationsResponse({
        context,
        response: [
          {
            label: 'rgb("#000000")',
            textEdit: {
              range: {
                start: { line: 1, character: colorStart },
                end: { line: 1, character: colorEnd }
              },
              newText: 'rgb("#000000")'
            },
            additionalTextEdits: [
              {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 0 }
                },
                newText: '#let palette = (:)\n'
              }
            ]
          }
        ]
      })
    ).toEqual([
      {
        label: 'rgb("#000000")',
        textEdit: {
          range: {
            start: { line: 0, character: colorStart },
            end: { line: 0, character: colorEnd }
          },
          newText: 'rgb("#000000")'
        }
      }
    ])
  })
})
