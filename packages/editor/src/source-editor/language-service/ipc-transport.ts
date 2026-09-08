import { invokeCancellableHostRequest } from '@tylina/editor-host/request-cancellation'
import type {
  SourceEditorLanguageServiceApi,
  SourceEditorLanguageServiceServerNotification
} from '@tylina/editor-host/source-editor-language-service'
import {
  createTinymistClientConfiguration,
  type TinymistClientConfiguration
} from '@tylina/editor-host/tinymist-client-config'
import type {
  SourceEditorDiagnosticMarker,
  SourceEditorLanguageServiceDiagnostic,
  SourceEditorLanguageServiceWorkspace
} from './bridge'
import type {
  SourceEditorLanguageServiceClient,
  SourceEditorLanguageServiceTransport
} from './client'
import {
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES
} from '../semantic-tokens'
import {
  parseTinymistCompileStatusNotification,
  type TinymistCompileStatus
} from './compile-status'

export interface SourceEditorLanguageServiceInitializeParams {
  processId: null
  rootPath: string
  rootUri: string
  capabilities: {
    textDocument: {
      codeAction: {
        resolveSupport: {
          properties: ['edit', 'command']
        }
      }
      completion: {
        completionItem: {
          insertReplaceSupport: true,
          commitCharactersSupport: true,
          resolveSupport: {
            properties: ['detail', 'documentation', 'additionalTextEdits']
          }
        }
      }
      definition: {
        dynamicRegistration: false
        linkSupport: true
      }
      documentSymbol: {
        dynamicRegistration: false
        hierarchicalDocumentSymbolSupport: true
        labelSupport: true
        symbolKind: {
          valueSet: number[]
        }
        tagSupport: {
          valueSet: [1]
        }
      }
      documentHighlight: {
        dynamicRegistration: false
      }
      documentLink: {
        dynamicRegistration: false
        tooltipSupport: true
      }
      colorProvider: {
        dynamicRegistration: false
      }
      foldingRange: {
        dynamicRegistration: false
        rangeLimit: 5000
        lineFoldingOnly: false
        foldingRangeKind: {
          valueSet: ['comment', 'imports', 'region']
        }
      }
      formatting: {
        dynamicRegistration: false
      }
      hover: Record<string, never>
      inlayHint: {
        dynamicRegistration: false
        resolveSupport: {
          properties: ['tooltip', 'textEdits', 'label', 'paddingLeft', 'paddingRight']
        }
      }
      publishDiagnostics: Record<string, never>
      rangeFormatting: {
        dynamicRegistration: false
      }
      references: {
        dynamicRegistration: false
      }
      rename: {
        dynamicRegistration: false
        prepareSupport: true
      }
      selectionRange: {
        dynamicRegistration: false
      }
      semanticTokens: {
        dynamicRegistration: false
        formats: ['relative']
        multilineTokenSupport: false
        overlappingTokenSupport: false
        requests: {
          full: {
            delta: true
          }
          range: false
        }
        tokenModifiers: string[]
        tokenTypes: string[]
      }
      signatureHelp: {
        dynamicRegistration: false
      }
      synchronization: Record<string, never>
    }
    workspace: {
      configuration: true
      executeCommand: {
        dynamicRegistration: false
      }
      workspaceFolders: true
    }
  }
  initializationOptions: TinymistClientConfiguration
  workspaceFolders: Array<{
    uri: string
    name: string
  }>
}

export function createSourceEditorLanguageServiceIpcTransport(
  api: SourceEditorLanguageServiceApi
): SourceEditorLanguageServiceTransport {
  return {
    notify(method, params) {
      return api.notify({ method, params })
    },
    request(method, params, signal) {
      return invokeCancellableHostRequest(signal,
        (requestId) => api.request({ method, params, ...(requestId ? { requestId } : {}) }),
        (requestId) => api.cancelRequest(requestId))
    }
  }
}

export async function initializeSourceEditorLanguageService({
  transport,
  workspace,
  signal
}: {
  transport: SourceEditorLanguageServiceTransport
  workspace: SourceEditorLanguageServiceWorkspace
  signal?: AbortSignal
}): Promise<unknown> {
  if (!transport.request) {
    throw new Error('Source editor language service transport does not support initialize')
  }

  const result = await transport.request(
    'initialize',
    createSourceEditorLanguageServiceInitializeParams(workspace),
    signal
  )
  signal?.throwIfAborted()
  await transport.notify('initialized', {})
  signal?.throwIfAborted()
  return result
}

export function createSourceEditorLanguageServiceInitializeParams(
  workspace: SourceEditorLanguageServiceWorkspace
): SourceEditorLanguageServiceInitializeParams {
  return {
    processId: null,
    rootPath: workspace.rootPath,
    rootUri: workspace.rootUri,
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
              1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
              18, 19, 20, 21, 22, 23, 24, 25, 26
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
        colorProvider: {
          dynamicRegistration: false
        },
        foldingRange: {
          dynamicRegistration: false,
          rangeLimit: 5000,
          lineFoldingOnly: false,
          foldingRangeKind: {
            valueSet: ['comment', 'imports', 'region']
          }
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
          requests: {
            full: {
              delta: true
            },
            range: false
          },
          tokenModifiers: [...TINYMIST_SEMANTIC_TOKEN_MODIFIERS],
          tokenTypes: [...TINYMIST_SEMANTIC_TOKEN_TYPES]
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
    initializationOptions: createTinymistClientConfiguration(),
    workspaceFolders: workspace.workspaceFolders
  }
}

export function connectSourceEditorLanguageServiceDiagnostics({
  api,
  client,
  onDiagnosticMarkers,
  onCompileStatus
}: {
  api: SourceEditorLanguageServiceApi
  client: SourceEditorLanguageServiceClient
  onDiagnosticMarkers?: (markers: SourceEditorDiagnosticMarker[]) => void
  onCompileStatus?: (status: TinymistCompileStatus) => void
}): () => void {
  return api.onNotification((notification) => {
    const compileStatus = parseTinymistCompileStatusNotification(notification)
    if (compileStatus) {
      onCompileStatus?.(compileStatus)
      return
    }
    const params = parsePublishDiagnosticsNotification(notification)
    if (!params) {
      return
    }

    const markers = client.publishDiagnostics(params)
    onDiagnosticMarkers?.(markers)
  })
}

function parsePublishDiagnosticsNotification(
  notification: SourceEditorLanguageServiceServerNotification
): { uri: string; diagnostics: SourceEditorLanguageServiceDiagnostic[] } | null {
  if (notification.method !== 'textDocument/publishDiagnostics') {
    return null
  }

  const params = notification.params as {
    uri?: unknown
    diagnostics?: unknown
  }
  if (typeof params?.uri !== 'string' || !Array.isArray(params.diagnostics)) {
    return null
  }

  return {
    uri: params.uri,
    diagnostics: params.diagnostics as SourceEditorLanguageServiceDiagnostic[]
  }
}
