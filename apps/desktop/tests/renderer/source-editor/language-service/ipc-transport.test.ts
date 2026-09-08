import { describe, expect, test, vi } from 'vitest'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

import { createWorkspaceState } from '@tylina/document-intelligence'

import type {
  SourceEditorLanguageServiceApi,
  SourceEditorLanguageServiceServerNotification
} from '@tylina/editor-host/source-editor-language-service'
import { createSourceEditorLanguageServiceWorkspace } from '../../../../../../packages/editor/src/source-editor/language-service/bridge'
import { createSourceEditorLanguageServiceClient } from '../../../../../../packages/editor/src/source-editor/language-service/client'
import {
  createSourceEditorLanguageServiceInitializeParams,
  connectSourceEditorLanguageServiceDiagnostics,
  createSourceEditorLanguageServiceIpcTransport,
  initializeSourceEditorLanguageService
} from '../../../../../../packages/editor/src/source-editor/language-service/ipc-transport'
import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'

describe('source editor language service IPC transport', () => {
  test('restores cancellation identity in the renderer after crossing contextBridge', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValueOnce({ '$tylina:engine-cancelled': true }).mockResolvedValueOnce(null)
    const transport = createSourceEditorLanguageServiceIpcTransport(api)
    await expect(transport.request!('textDocument/hover', {})).rejects.toBeInstanceOf(EngineOperationCancelled)
    await expect(transport.request!('textDocument/hover', {})).resolves.toBeNull()
  })

  test('lets the renderer client send document lifecycle and request traffic through preload API', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ contents: 'hover result' })
    const transport = createSourceEditorLanguageServiceIpcTransport(api)
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= 中文\n#rect()\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const client = createSourceEditorLanguageServiceClient({ transport })

    await client.syncDocument({ document })
    await expect(client.requestHover({ document, offset: document.text.indexOf('rect') })).resolves.toEqual(
      { contents: 'hover result' }
    )

    expect(api.notify).toHaveBeenCalledWith({
      method: 'textDocument/didOpen',
      params: {
        textDocument: {
          uri: 'untitled:///main.typ',
          languageId: 'typst',
          version: 1,
          text: '= 中文\n#rect()\n'
        }
      }
    })
    expect(api.request).toHaveBeenCalledWith({
      method: 'textDocument/hover',
      params: {
        textDocument: { uri: 'untitled:///main.typ' },
        position: { line: 1, character: 1 }
      }
    })
  })

  test('declares completion edit and commit character support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Tylina\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          completion: {
            completionItem: {
              insertReplaceSupport: true,
              commitCharactersSupport: true,
              resolveSupport: {
                properties: ['detail', 'documentation', 'additionalTextEdits']
              }
            }
          }
        }
      }
    })
  })

  test('declares workspace executeCommand support for Tinymist pin main', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '= Tylina\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        workspace: {
          executeCommand: {
            dynamicRegistration: false
          }
        }
      }
    })
  })

  test('declares signature help support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#rect(width: 10pt)\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          signatureHelp: {
            dynamicRegistration: false
          }
        }
      }
    })
  })

  test('declares document highlight support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          documentHighlight: {
            dynamicRegistration: false
          }
        }
      }
    })
  })

  test('declares document link support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": alpha\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          documentLink: {
            dynamicRegistration: false,
            tooltipSupport: true
          }
        }
      }
    })
  })

  test('declares folding range support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Heading\n#let block = {\n  1\n}\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          foldingRange: {
            dynamicRegistration: false,
            rangeLimit: 5000,
            lineFoldingOnly: false,
            foldingRangeKind: {
              valueSet: ['comment', 'imports', 'region']
            }
          }
        }
      }
    })
  })

  test('declares document color support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#rect(fill: rgb("#336699"))\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          colorProvider: {
            dynamicRegistration: false
          }
        }
      }
    })
  })

  test('declares inlay hint support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let f(x, y) = x + y\n#f(1, 2)\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          inlayHint: {
            dynamicRegistration: false,
            resolveSupport: {
              properties: ['tooltip', 'textEdits', 'label', 'paddingLeft', 'paddingRight']
            }
          }
        }
      }
    })
  })

  test('declares semantic token delta support for Tinymist initialize', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha\n'
      }
    })

    expect(
      createSourceEditorLanguageServiceInitializeParams(
        createSourceEditorLanguageServiceWorkspace(workspace)
      )
    ).toMatchObject({
      capabilities: {
        textDocument: {
          semanticTokens: {
            requests: {
              full: {
                delta: true
              },
              range: false
            }
          }
        }
      }
    })
  })

  test('sends standard initialize and initialized before syncing source documents', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({
      capabilities: {
        hoverProvider: true
      }
    })
    const transport = createSourceEditorLanguageServiceIpcTransport(api)
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Tylina\n'
      }
    })

    await expect(
      initializeSourceEditorLanguageService({
        transport,
        workspace: createSourceEditorLanguageServiceWorkspace(workspace)
      })
    ).resolves.toEqual({
      capabilities: {
        hoverProvider: true
      }
    })

    expect(api.request).toHaveBeenCalledWith({
      method: 'initialize',
      params: {
        processId: null,
        rootPath: '/untitled',
        rootUri: 'untitled:///',
        capabilities: {
          textDocument: {
            codeAction: {
              resolveSupport: {
                properties: ['edit', 'command']
              }
            },
            completion: {
              completionItem: {
                insertReplaceSupport: true,
                commitCharactersSupport: true,
                resolveSupport: {
                  properties: ['detail', 'documentation', 'additionalTextEdits']
                }
              }
            },
            definition: {
              dynamicRegistration: false,
              linkSupport: true
            },
            documentSymbol: {
              dynamicRegistration: false,
              hierarchicalDocumentSymbolSupport: true,
              labelSupport: true,
              symbolKind: {
                valueSet: [
                  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
                  17, 18, 19, 20, 21, 22, 23, 24, 25, 26
                ]
              },
              tagSupport: {
                valueSet: [1]
              }
            },
            documentHighlight: {
              dynamicRegistration: false
            },
            documentLink: {
              dynamicRegistration: false,
              tooltipSupport: true
            },
            foldingRange: {
              dynamicRegistration: false,
              rangeLimit: 5000,
              lineFoldingOnly: false,
              foldingRangeKind: {
                valueSet: ['comment', 'imports', 'region']
              }
            },
            colorProvider: {
              dynamicRegistration: false
            },
            formatting: {
              dynamicRegistration: false
            },
            hover: {},
            inlayHint: {
              dynamicRegistration: false,
              resolveSupport: {
                properties: ['tooltip', 'textEdits', 'label', 'paddingLeft', 'paddingRight']
              }
            },
            publishDiagnostics: {},
            rangeFormatting: {
              dynamicRegistration: false
            },
            references: {
              dynamicRegistration: false
            },
            rename: {
              dynamicRegistration: false,
              prepareSupport: true
            },
            selectionRange: {
              dynamicRegistration: false
            },
            signatureHelp: {
              dynamicRegistration: false
            },
            semanticTokens: {
              dynamicRegistration: false,
              formats: ['relative'],
              multilineTokenSupport: false,
              overlappingTokenSupport: false,
              requests: { full: { delta: true }, range: false },
              tokenModifiers: [
                'strong',
                'emph',
                'math',
                'readonly',
                'static',
                'defaultLibrary'
              ],
              tokenTypes: [
                'comment',
                'string',
                'keyword',
                'operator',
                'number',
                'function',
                'decorator',
                'type',
                'namespace',
                'bool',
                'punct',
                'escape',
                'link',
                'raw',
                'label',
                'ref',
                'heading',
                'marker',
                'term',
                'delim',
                'pol',
                'error',
                'text'
              ]
            },
            synchronization: {}
          },
          workspace: {
            configuration: true,
            executeCommand: {
              dynamicRegistration: false
            },
            workspaceFolders: true
          }
        },
        initializationOptions: {
          compileStatus: 'enable',
          formatterMode: 'typstyle',
          triggerSuggest: true,
          triggerParameterHints: true,
          triggerSuggestAndParameterHints: true,
          supportHtmlInMarkdown: true,
          supportClientCodelens: true,
          supportExtendedCodeAction: true,
          customizedShowDocument: true,
          delegateFsRequests: false
        },
        workspaceFolders: [
          {
            uri: 'untitled:///',
            name: 'Untitled'
          }
        ]
      }
    })
    expect(api.notify).toHaveBeenCalledWith({
      method: 'initialized',
      params: {}
    })
  })

  test('maps Tinymist publishDiagnostics notifications into synced source document markers', async () => {
    const api = createLanguageServiceApi()
    const transport = createSourceEditorLanguageServiceIpcTransport(api)
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let value = 1\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const client = createSourceEditorLanguageServiceClient({ transport })
    const onDiagnosticMarkers = vi.fn()

    await client.syncDocument({ document })
    const disconnect = connectSourceEditorLanguageServiceDiagnostics({
      api,
      client,
      onDiagnosticMarkers
    })

    emitNotification(api, {
      method: 'textDocument/publishDiagnostics',
      params: {
        uri: document.uri,
        diagnostics: [
          {
            range: {
              start: { line: 0, character: 1 },
              end: { line: 0, character: 4 }
            },
            severity: 1,
            message: '中文 diagnostic',
            source: 'tinymist'
          }
        ]
      }
    })

    expect(onDiagnosticMarkers).toHaveBeenCalledWith([
      {
        uri: 'untitled:///main.typ',
        sourceSelection: {
          start: 'A'.length,
          end: 'A中😀'.length
        },
        severity: 'error',
        message: '中文 diagnostic',
        source: 'tinymist'
      }
    ])

    disconnect()
  })
})

type TestLanguageServiceApi = SourceEditorLanguageServiceApi & {
  _notificationHandlers: Array<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  >
}

function createLanguageServiceApi(): TestLanguageServiceApi {
  const notificationHandlers: Array<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  > = []

  return {
    cancelRequest: vi.fn(async () => undefined),
    request: vi.fn<SourceEditorLanguageServiceApi['request']>(),
    notify: vi.fn<SourceEditorLanguageServiceApi['notify']>(async () => undefined),
    onNotification: vi.fn<SourceEditorLanguageServiceApi['onNotification']>((handler) => {
      notificationHandlers.push(handler)
      return () => {
        const index = notificationHandlers.indexOf(handler)
        if (index !== -1) {
          notificationHandlers.splice(index, 1)
        }
      }
    }),
    _notificationHandlers: notificationHandlers
  }
}

function emitNotification(
  api: TestLanguageServiceApi,
  notification: SourceEditorLanguageServiceServerNotification
): void {
  for (const handler of api._notificationHandlers) {
    handler(notification)
  }
}
