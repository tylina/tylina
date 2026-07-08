import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  createMonacoInlayHintCache,
  createMonacoInlayHints,
  getMonacoInlayHintLspItem,
  resolveMonacoInlayHint,
  type MonacoInlayHint
} from './source-editor/monaco/inlay-hints'
import {
  createMonacoCodeActionList,
  getMonacoCodeActionLspAction,
  resolveMonacoCodeAction,
  type MonacoCodeAction
} from './source-editor/monaco/code-actions'
import {
  createMonacoCompletionList,
  getMonacoCompletionLspItem,
  resolveMonacoCompletionSuggestion,
  type MonacoCompletionSuggestion
} from './source-editor/monaco/completion'
import {
  createMonacoColorPresentations,
  createMonacoDefinitionLinks,
  createMonacoDocumentColors,
  createMonacoDocumentHighlights,
  createMonacoDocumentLinks,
  createMonacoDocumentSymbols,
  createMonacoPrepareRename,
  createMonacoReferenceLocations,
  createMonacoSelectionRanges,
  createMonacoSignatureHelp,
  createMonacoTextEdits,
  createMonacoWorkspaceEdit
} from './source-editor/monaco/language-features'
import { createSourceEditorFormattingOptions } from './source-editor/monaco/formatting'
import {
  TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
  TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS
} from './source-editor/monaco/typst-config'
import type { SourceEditorDiagnosticMarker } from './source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor/language-service/session'
import {
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES,
  applySemanticTokenDeltaResponse,
  createMonacoSemanticTokens
} from './source-editor/semantic-tokens'
import {
  localizeSourceLensCodeActionsResponse,
  localizeSourceLensColorPresentationsResponse,
  localizeSourceLensCompletionResponse,
  localizeSourceLensDocumentColorsResponse,
  localizeSourceLensDocumentHighlightsResponse,
  localizeSourceLensDocumentLinksResponse,
  localizeSourceLensInlayHintsResponse,
  localizeSourceLensSemanticTokensResponse,
  localizeSourceLensSelectionRangesResponse,
  localizeSourceLensTextEditsResponse,
  type SourceLensLanguageContext
} from './source-lens-language-context'
import {
  localizeSourceLensDefinitionResponse,
  localizeSourceLensDocumentSymbolsResponse,
  localizeSourceLensPrepareRenameResponse,
  localizeSourceLensReferenceLocationsResponse,
  localizeSourceLensRenameWorkspaceEdit
} from './source-lens-language-navigation'
import {
  createMonacoCompletionRange,
  createSourceEditorCompletionContextFromMonaco,
  createSourceLensHover,
  createSourceLensLanguageFeatureDocumentRequest,
  createSourceLensLanguageFeatureRangeRequest,
  createSourceLensLanguageFeatureRequest,
  emptySourceLensMonacoCodeActionList,
  emptySourceLensMonacoInlayHintList
} from './source-lens-monaco-language-provider-helpers'

export function registerSourceLensMonacoLanguageProviders({
  languageId,
  modelRef,
  languageContextRef,
  languageServiceSessionRef,
  diagnosticMarkersRef
}: {
  languageId: string
  modelRef: { current: monaco.editor.ITextModel | null }
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: { current: SourceEditorLanguageServiceSession | null }
  diagnosticMarkersRef: { current: SourceEditorDiagnosticMarker[] }
}) {
  let sourceSemanticTokensCache: { resultId: string; data: number[] } | null = null
  const inlayHintsCache = createMonacoInlayHintCache<
    monaco.languages.InlayHintKind,
    monaco.Uri
  >()

  return [
    monaco.languages.registerCompletionItemProvider(languageId, {
      triggerCharacters: TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
      async provideCompletionItems(model, position, completionContext) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return { suggestions: [] }
        }

        try {
          const response = await request.session.client.requestCompletion({
            document: request.context.document,
            offset: request.sourceOffset,
            context: createSourceEditorCompletionContextFromMonaco(completionContext)
          })
          return createMonacoCompletionList({
            response: localizeSourceLensCompletionResponse({
              context: request.context,
              response
            }),
            range: createMonacoCompletionRange(model, position),
            completionItemKinds: {
              class: monaco.languages.CompletionItemKind.Class,
              file: monaco.languages.CompletionItemKind.File,
              function: monaco.languages.CompletionItemKind.Function,
              keyword: monaco.languages.CompletionItemKind.Keyword,
              method: monaco.languages.CompletionItemKind.Method,
              module: monaco.languages.CompletionItemKind.Module,
              property: monaco.languages.CompletionItemKind.Property,
              reference: monaco.languages.CompletionItemKind.Reference,
              snippet: monaco.languages.CompletionItemKind.Snippet,
              text: monaco.languages.CompletionItemKind.Text,
              value: monaco.languages.CompletionItemKind.Value,
              variable: monaco.languages.CompletionItemKind.Variable
            },
            completionItemInsertTextRules: {
              insertAsSnippet: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            }
          })
        } catch (error) {
          console.error('Source lens completion failed', error)
          return { suggestions: [] }
        }
      },
      async resolveCompletionItem(item) {
        const lspItem = getMonacoCompletionLspItem(item)
        const context = languageContextRef.current
        const session = languageServiceSessionRef.current
        if (
          !lspItem ||
          !context ||
          !session ||
          !session.supportsCompletionItemResolve() ||
          !session.client.getState().openDocuments[context.document.uri]
        ) {
          return item
        }

        try {
          const response = await session.client.requestCompletionItemResolve({
            item: lspItem
          })
          const localizedResponse = localizeSourceLensCompletionResponse({
            context,
            response: [response]
          })
          const localizedItem = Array.isArray(localizedResponse)
            ? localizedResponse[0]
            : response
          return resolveMonacoCompletionSuggestion({
            suggestion: item as MonacoCompletionSuggestion,
            response: localizedItem ?? response,
            completionItemKinds: {
              class: monaco.languages.CompletionItemKind.Class,
              file: monaco.languages.CompletionItemKind.File,
              function: monaco.languages.CompletionItemKind.Function,
              keyword: monaco.languages.CompletionItemKind.Keyword,
              method: monaco.languages.CompletionItemKind.Method,
              module: monaco.languages.CompletionItemKind.Module,
              property: monaco.languages.CompletionItemKind.Property,
              reference: monaco.languages.CompletionItemKind.Reference,
              snippet: monaco.languages.CompletionItemKind.Snippet,
              text: monaco.languages.CompletionItemKind.Text,
              value: monaco.languages.CompletionItemKind.Value,
              variable: monaco.languages.CompletionItemKind.Variable
            },
            completionItemInsertTextRules: {
              insertAsSnippet: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            }
          }) as monaco.languages.CompletionItem
        } catch (error) {
          console.error('Source lens completion resolve failed', error)
          return item
        }
      }
    }),
    monaco.languages.registerHoverProvider(languageId, {
      async provideHover(model, position) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return null
        }

        try {
          const response = await request.session.client.requestHover({
            document: request.context.document,
            offset: request.sourceOffset
          })
          return createSourceLensHover({
            response,
            model,
            context: request.context,
            diagnosticMarkers: diagnosticMarkersRef.current,
            localOffset: model.getOffsetAt(position)
          })
        } catch (error) {
          console.error('Source lens hover failed', error)
          return createSourceLensHover({
            response: null,
            model,
            context: request.context,
            diagnosticMarkers: diagnosticMarkersRef.current,
            localOffset: model.getOffsetAt(position)
          })
        }
      }
    }),
    monaco.languages.registerSignatureHelpProvider(languageId, {
      signatureHelpTriggerCharacters: TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS,
      async provideSignatureHelp(model, position) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return null
        }

        try {
          const response = await request.session.client.requestSignatureHelp({
            document: request.context.document,
            offset: request.sourceOffset
          })
          return createMonacoSignatureHelp({ response })
        } catch (error) {
          console.error('Source lens signature help failed', error)
          return null
        }
      }
    }),
    monaco.languages.registerDocumentHighlightProvider(languageId, {
      async provideDocumentHighlights(model, position) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestDocumentHighlights({
            document: request.context.document,
            offset: request.sourceOffset
          })
          return createMonacoDocumentHighlights({
            response: localizeSourceLensDocumentHighlightsResponse({
              context: request.context,
              response
            }),
            documentHighlightKinds: {
              text: monaco.languages.DocumentHighlightKind.Text,
              read: monaco.languages.DocumentHighlightKind.Read,
              write: monaco.languages.DocumentHighlightKind.Write
            }
          })
        } catch (error) {
          console.error('Source lens document highlights failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerLinkProvider(languageId, {
      async provideLinks(model) {
        const request = createSourceLensLanguageFeatureDocumentRequest({
          model,
          modelRef,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return { links: [] }
        }

        try {
          const response = await request.session.client.requestDocumentLinks({
            document: request.context.document
          })
          return createMonacoDocumentLinks({
            response: localizeSourceLensDocumentLinksResponse({
              context: request.context,
              response
            }),
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          console.error('Source lens document links failed', error)
          return { links: [] }
        }
      }
    }),
    monaco.languages.registerColorProvider(languageId, {
      async provideDocumentColors(model) {
        const request = createSourceLensLanguageFeatureDocumentRequest({
          model,
          modelRef,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestDocumentColors({
            document: request.context.document
          })
          return createMonacoDocumentColors({
            response: localizeSourceLensDocumentColorsResponse({
              context: request.context,
              response
            })
          })
        } catch (error) {
          console.error('Source lens document colors failed', error)
          return []
        }
      },
      async provideColorPresentations(model, colorInfo) {
        const request = createSourceLensLanguageFeatureRangeRequest({
          model,
          modelRef,
          range: colorInfo.range,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestColorPresentations({
            document: request.context.document,
            color: colorInfo.color,
            range: request.sourceRange
          })
          return createMonacoColorPresentations({
            response: localizeSourceLensColorPresentationsResponse({
              context: request.context,
              response
            })
          })
        } catch (error) {
          console.error('Source lens color presentations failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerDocumentFormattingEditProvider(languageId, {
      async provideDocumentFormattingEdits(model, options) {
        const request = createSourceLensLanguageFeatureRangeRequest({
          model,
          modelRef,
          range: model.getFullModelRange(),
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestRangeFormatting({
            document: request.context.document,
            range: request.sourceRange,
            options: createSourceEditorFormattingOptions(options)
          })
          return createMonacoTextEdits({
            response: localizeSourceLensTextEditsResponse({
              context: request.context,
              response
            })
          })
        } catch (error) {
          console.error('Source lens formatting failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerDocumentRangeFormattingEditProvider(languageId, {
      async provideDocumentRangeFormattingEdits(model, range, options) {
        const request = createSourceLensLanguageFeatureRangeRequest({
          model,
          modelRef,
          range,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestRangeFormatting({
            document: request.context.document,
            range: request.sourceRange,
            options: createSourceEditorFormattingOptions(options)
          })
          return createMonacoTextEdits({
            response: localizeSourceLensTextEditsResponse({
              context: request.context,
              response
            })
          })
        } catch (error) {
          console.error('Source lens range formatting failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerCodeActionProvider(languageId, {
      async provideCodeActions(model, range, context) {
        const request = createSourceLensLanguageFeatureRangeRequest({
          model,
          modelRef,
          range,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return emptySourceLensMonacoCodeActionList()
        }

        try {
          const response = await request.session.client.requestCodeActions({
            document: request.context.document,
            range: request.sourceRange,
            ...(context.only ? { only: [context.only] } : {}),
            ...(context.trigger ? { triggerKind: context.trigger as 1 | 2 } : {})
          })
          return createMonacoCodeActionList({
            response: localizeSourceLensCodeActionsResponse({
              context: request.context,
              lensUri: model.uri.toString(),
              response
            }),
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          console.error('Source lens code action failed', error)
          return emptySourceLensMonacoCodeActionList()
        }
      },
      async resolveCodeAction(action) {
        const lspAction = getMonacoCodeActionLspAction(action)
        const context = languageContextRef.current
        const session = languageServiceSessionRef.current
        const model = modelRef.current
        if (
          !lspAction ||
          !context ||
          !session ||
          !model ||
          !session.client.getState().openDocuments[context.document.uri]
        ) {
          return action
        }

        try {
          const response = await session.client.requestCodeActionResolve({
            action: lspAction
          })
          const localizedResponse = localizeSourceLensCodeActionsResponse({
            context,
            lensUri: model.uri.toString(),
            response: [response]
          })
          const localizedAction = localizedResponse[0] ?? response
          return resolveMonacoCodeAction({
            action: action as MonacoCodeAction<monaco.Uri>,
            response: localizedAction,
            createResource: (uri) => monaco.Uri.parse(uri)
          }) as monaco.languages.CodeAction
        } catch (error) {
          console.error('Source lens code action resolve failed', error)
          return action
        }
      }
    }),
    monaco.languages.registerDefinitionProvider(languageId, {
      async provideDefinition(model, position) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestDefinition({
            document: request.context.document,
            offset: request.sourceOffset
          })
          return createMonacoDefinitionLinks({
            response: localizeSourceLensDefinitionResponse({
              context: request.context,
              lensUri: model.uri.toString(),
              response
            }),
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          console.error('Source lens definition failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerReferenceProvider(languageId, {
      async provideReferences(model, position, context) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestReferences({
            document: request.context.document,
            offset: request.sourceOffset,
            includeDeclaration: context.includeDeclaration
          })
          return createMonacoReferenceLocations({
            response: localizeSourceLensReferenceLocationsResponse({
              context: request.context,
              lensUri: model.uri.toString(),
              response
            }),
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          console.error('Source lens references failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerDocumentSymbolProvider(languageId, {
      displayName: 'Tinymist',
      async provideDocumentSymbols(model) {
        const request = createSourceLensLanguageFeatureDocumentRequest({
          model,
          modelRef,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestDocumentSymbols({
            document: request.context.document
          })
          return createMonacoDocumentSymbols({
            response: localizeSourceLensDocumentSymbolsResponse({
              context: request.context,
              response
            })
          })
        } catch (error) {
          console.error('Source lens document symbols failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerRenameProvider(languageId, {
      async resolveRenameLocation(model, position) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return null
        }

        try {
          const response = await request.session.client.requestPrepareRename({
            document: request.context.document,
            offset: request.sourceOffset
          })
          const renameLocation = createMonacoPrepareRename({
            response: localizeSourceLensPrepareRenameResponse({
              context: request.context,
              response
            })
          })
          if (!renameLocation) {
            return null
          }

          return {
            range: renameLocation.range,
            text: renameLocation.placeholder ?? model.getValueInRange(renameLocation.range)
          }
        } catch (error) {
          console.error('Source lens prepare rename failed', error)
          return null
        }
      },
      async provideRenameEdits(model, position, newName) {
        const request = createSourceLensLanguageFeatureRequest({
          model,
          modelRef,
          position,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return null
        }

        try {
          const response = await request.session.client.requestRename({
            document: request.context.document,
            offset: request.sourceOffset,
            newName
          })
          return createMonacoWorkspaceEdit({
            edit: localizeSourceLensRenameWorkspaceEdit({
              context: request.context,
              lensUri: model.uri.toString(),
              edit: response
            }),
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          console.error('Source lens rename failed', error)
          return null
        }
      }
    }),
    monaco.languages.registerSelectionRangeProvider(languageId, {
      async provideSelectionRanges(model, positions) {
        const request = createSourceLensLanguageFeatureDocumentRequest({
          model,
          modelRef,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.session.client.requestSelectionRanges({
            document: request.context.document,
            offsets: positions.map((position) => {
              const localOffset = model.getOffsetAt(position)
              return request.context.toSourceSelection({
                start: localOffset,
                end: localOffset
              }).start
            })
          })
          return createMonacoSelectionRanges({
            response: localizeSourceLensSelectionRangesResponse({
              context: request.context,
              response
            })
          })
        } catch (error) {
          console.error('Source lens selection ranges failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerInlayHintsProvider(languageId, {
      async provideInlayHints(model, range) {
        const request = createSourceLensLanguageFeatureRangeRequest({
          model,
          modelRef,
          range,
          languageContextRef,
          languageServiceSessionRef
        })
        if (!request) {
          return emptySourceLensMonacoInlayHintList()
        }

        try {
          const response = await request.session.client.requestInlayHints({
            document: request.context.document,
            range: request.sourceRange
          })
          return inlayHintsCache.remember({
            key: {
              uri: request.context.document.uri,
              scope: createSourceLensInlayHintCacheScope(request.context),
              range
            },
            list: createMonacoInlayHints({
              response: localizeSourceLensInlayHintsResponse({
                context: request.context,
                response
              }),
              inlayHintKinds: {
                type: monaco.languages.InlayHintKind.Type,
                parameter: monaco.languages.InlayHintKind.Parameter
              },
              createResource: (uri) => monaco.Uri.parse(uri)
            })
          })
        } catch (error) {
          console.error('Source lens inlay hints failed', error)
          return (
            inlayHintsCache.restore({
              uri: request.context.document.uri,
              scope: createSourceLensInlayHintCacheScope(request.context),
              range
            }) ?? emptySourceLensMonacoInlayHintList()
          )
        }
      },
      async resolveInlayHint(hint) {
        const lspHint = getMonacoInlayHintLspItem(hint)
        const context = languageContextRef.current
        const session = languageServiceSessionRef.current
        if (
          !lspHint ||
          !context ||
          !session ||
          !session.client.getState().openDocuments[context.document.uri]
        ) {
          return hint
        }

        try {
          const response = await session.client.requestInlayHintResolve({
            hint: lspHint
          })
          const localizedResponse = localizeSourceLensInlayHintsResponse({
            context,
            response: [response]
          })
          const localizedHint = localizedResponse[0] ?? response
          return resolveMonacoInlayHint({
            hint: hint as MonacoInlayHint<monaco.languages.InlayHintKind, monaco.Uri>,
            response: localizedHint,
            inlayHintKinds: {
              type: monaco.languages.InlayHintKind.Type,
              parameter: monaco.languages.InlayHintKind.Parameter
            },
            createResource: (uri) => monaco.Uri.parse(uri)
          }) as monaco.languages.InlayHint
        } catch (error) {
          console.error('Source lens inlay hint resolve failed', error)
          return hint
        }
      }
    }),
    monaco.languages.registerDocumentSemanticTokensProvider(languageId, {
      getLegend() {
        return {
          tokenModifiers: [...TINYMIST_SEMANTIC_TOKEN_MODIFIERS],
          tokenTypes: [...TINYMIST_SEMANTIC_TOKEN_TYPES]
        }
      },
      async provideDocumentSemanticTokens(model, lastResultId) {
        const context = languageContextRef.current
        const session = languageServiceSessionRef.current
        if (
          model !== modelRef.current ||
          !context ||
          !session ||
          !session.client.getState().openDocuments[context.document.uri]
        ) {
          return null
        }

        try {
          const response = await requestSourceLensSemanticTokens({
            context,
            lastResultId,
            session,
            sourceSemanticTokensCache
          })
          sourceSemanticTokensCache = createSourceSemanticTokensCacheEntry(response)
          const localizedResponse = localizeSourceLensSemanticTokensResponse({
            context,
            response
          })
          return createMonacoSemanticTokens(localizedResponse, {
            source: model.getValue()
          })
        } catch (error) {
          console.error('Source lens semantic tokens failed', error)
          return null
        }
      },
      releaseDocumentSemanticTokens() {}
    })
  ]
}

function createSourceLensInlayHintCacheScope(context: SourceLensLanguageContext): string {
  return `${context.replaceRange.start}:${context.replaceRange.end}`
}

async function requestSourceLensSemanticTokens({
  context,
  lastResultId,
  session,
  sourceSemanticTokensCache
}: {
  context: SourceLensLanguageContext
  lastResultId: string | null | undefined
  session: SourceEditorLanguageServiceSession
  sourceSemanticTokensCache: { resultId: string; data: number[] } | null
}): Promise<unknown> {
  if (
    typeof lastResultId === 'string' &&
    lastResultId.length > 0 &&
    sourceSemanticTokensCache?.resultId === lastResultId
  ) {
    const deltaResponse = applySemanticTokenDeltaResponse({
      previousData: sourceSemanticTokensCache.data,
      response: await session.client.requestSemanticTokensFullDelta({
        document: context.document,
        previousResultId: lastResultId
      })
    })

    if (deltaResponse) {
      return deltaResponse
    }
  }

  return session.client.requestSemanticTokens({
    document: context.document
  })
}

function createSourceSemanticTokensCacheEntry(
  response: unknown
): { resultId: string; data: number[] } | null {
  if (
    typeof response === 'object' &&
    response !== null &&
    'resultId' in response &&
    'data' in response &&
    typeof response.resultId === 'string' &&
    Array.isArray(response.data) &&
    response.data.every((token) => Number.isInteger(token) && token >= 0) &&
    response.data.length % 5 === 0
  ) {
    return {
      resultId: response.resultId,
      data: [...response.data]
    }
  }

  return null
}
