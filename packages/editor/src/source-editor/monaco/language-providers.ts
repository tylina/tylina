import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { reportLanguageServiceError } from '../language-service/errors'

import {
  createMonacoCodeActionList,
  getMonacoCodeActionLspAction,
  resolveMonacoCodeAction,
  type MonacoCodeAction
} from './code-actions'
import { createSourceEditorFormattingOptions } from './formatting'
import {
  createMonacoRenameEditRejection,
  createMonacoRenameRejection,
  RENAME_NOT_AVAILABLE_REASON,
  RENAME_NOT_READY_REASON,
  RENAME_PREPARE_FAILED_REASON
} from './rename'
import {
  createMonacoCompletionRange,
  createMonacoLanguageFeatureDocumentRequest,
  createMonacoLanguageFeatureRangeRequest,
  createMonacoLanguageFeatureRequest,
  createSourceEditorCompletionContextFromMonaco,
  createSourceEditorHover,
  emptyMonacoCodeActionList,
  emptyMonacoInlayHintList
} from './language-provider-helpers'
import {
  createMonacoInlayHintCache,
  createMonacoInlayHints,
  getMonacoInlayHintLspItem,
  resolveMonacoInlayHint,
  type MonacoInlayHint
} from './inlay-hints'
import {
  createMonacoCompletionList,
  getMonacoCompletionLspItem,
  resolveMonacoCompletionSuggestion,
  type MonacoCompletionSuggestion
} from './completion'
import {
  createMonacoColorPresentations,
  createMonacoDefinitionLinks,
  createMonacoDocumentColors,
  createMonacoDocumentHighlights,
  createMonacoDocumentLinks,
  createMonacoDocumentSymbols,
  createMonacoFoldingRanges,
  createMonacoPrepareRename,
  createMonacoReferenceLocations,
  createMonacoSelectionRanges,
  createMonacoSignatureHelp,
  createMonacoTextEdits,
  createMonacoWorkspaceEdit
} from './language-features'
import {
  TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
  TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS
} from './typst-config'
import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../language-service/session'
import type { SourceEditorDocument } from '../model'
import {
  captureSemanticTokensModelSnapshot,
  createMonacoSemanticTokens,
  isSemanticTokensModelSnapshotCurrent,
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES
} from '../semantic-tokens'

export function registerMonacoSourceEditorLanguageProviders({
  languageId,
  sourceDocumentRef,
  languageServiceSessionRef,
  diagnosticMarkersRef
}: {
  languageId: string
  sourceDocumentRef: { current: SourceEditorDocument }
  languageServiceSessionRef: { current: SourceEditorLanguageServiceSession | null }
  diagnosticMarkersRef: { current: SourceEditorDiagnosticMarker[] }
}): monaco.IDisposable[] {
  const inlayHintsCache = createMonacoInlayHintCache<
    monaco.languages.InlayHintKind,
    monaco.Uri
  >()

  return [
    monaco.languages.registerCompletionItemProvider(languageId, {
      triggerCharacters: TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
      async provideCompletionItems(model, position, context) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return { suggestions: [] }
        }

        try {
          const response = await request.languageServiceSession.client.requestCompletion({
            document: request.sourceDocument,
            offset: request.offset,
            context: createSourceEditorCompletionContextFromMonaco(context)
          })
          return createMonacoCompletionList({
            response,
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
          reportLanguageServiceError('Source editor completion failed', error)
          return { suggestions: [] }
        }
      },
      async resolveCompletionItem(item) {
        const lspItem = getMonacoCompletionLspItem(item)
        const languageServiceSession = languageServiceSessionRef.current
        const sourceDocument = sourceDocumentRef.current
        if (
          !lspItem ||
          !languageServiceSession ||
          !languageServiceSession.supportsCompletionItemResolve() ||
          !languageServiceSession.client.getState().openDocuments[sourceDocument.uri]
        ) {
          return item
        }

        try {
          const response = await languageServiceSession.client.requestCompletionItemResolve({
            item: lspItem
          })
          return resolveMonacoCompletionSuggestion({
            suggestion: item as MonacoCompletionSuggestion,
            response,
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
          reportLanguageServiceError('Source editor completion resolve failed', error)
          return item
        }
      }
    }),
    monaco.languages.registerHoverProvider(languageId, {
      async provideHover(model, position) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return null
        }

        try {
          const response = await request.languageServiceSession.client.requestHover({
            document: request.sourceDocument,
            offset: request.offset
          })
          return createSourceEditorHover({
            response,
            diagnosticMarkers: diagnosticMarkersRef.current,
            offset: request.offset,
            uri: request.sourceDocument.uri
          })
        } catch (error) {
          reportLanguageServiceError('Source editor hover failed', error)
          return createSourceEditorHover({
            response: null,
            diagnosticMarkers: diagnosticMarkersRef.current,
            offset: request.offset,
            uri: request.sourceDocument.uri
          })
        }
      }
    }),
    monaco.languages.registerSignatureHelpProvider(languageId, {
      signatureHelpTriggerCharacters: TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS,
      async provideSignatureHelp(model, position) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return null
        }

        try {
          const response = await request.languageServiceSession.client.requestSignatureHelp({
            document: request.sourceDocument,
            offset: request.offset
          })
          return createMonacoSignatureHelp({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor signature help failed', error)
          return null
        }
      }
    }),
    monaco.languages.registerDocumentHighlightProvider(languageId, {
      async provideDocumentHighlights(model, position) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response =
            await request.languageServiceSession.client.requestDocumentHighlights({
              document: request.sourceDocument,
              offset: request.offset
            })
          return createMonacoDocumentHighlights({
            response,
            documentHighlightKinds: {
              text: monaco.languages.DocumentHighlightKind.Text,
              read: monaco.languages.DocumentHighlightKind.Read,
              write: monaco.languages.DocumentHighlightKind.Write
            }
          })
        } catch (error) {
          reportLanguageServiceError('Source editor document highlights failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerLinkProvider(languageId, {
      async provideLinks(model) {
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return { links: [] }
        }

        try {
          const response = await request.languageServiceSession.client.requestDocumentLinks({
            document: request.sourceDocument
          })
          return createMonacoDocumentLinks({
            response,
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          reportLanguageServiceError('Source editor document links failed', error)
          return { links: [] }
        }
      }
    }),
    monaco.languages.registerFoldingRangeProvider(languageId, {
      async provideFoldingRanges(model) {
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestFoldingRanges({
            document: request.sourceDocument
          })
          return createMonacoFoldingRanges({
            response,
            foldingRangeKinds: {
              comment: monaco.languages.FoldingRangeKind.Comment,
              imports: monaco.languages.FoldingRangeKind.Imports,
              region: monaco.languages.FoldingRangeKind.Region
            }
          })
        } catch (error) {
          reportLanguageServiceError('Source editor folding ranges failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerColorProvider(languageId, {
      async provideDocumentColors(model) {
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestDocumentColors({
            document: request.sourceDocument
          })
          return createMonacoDocumentColors({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor document colors failed', error)
          return []
        }
      },
      async provideColorPresentations(model, colorInfo) {
        const request = await createMonacoLanguageFeatureRangeRequest({
          model,
          range: colorInfo.range,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response =
            await request.languageServiceSession.client.requestColorPresentations({
              document: request.sourceDocument,
              color: colorInfo.color,
              range: request.sourceRange
            })
          return createMonacoColorPresentations({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor color presentations failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerInlayHintsProvider(languageId, {
      async provideInlayHints(model, range) {
        const request = await createMonacoLanguageFeatureRangeRequest({
          model,
          range,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return (
            inlayHintsCache.restore({
              uri: sourceDocumentRef.current.uri,
              range
            }) ?? emptyMonacoInlayHintList()
          )
        }

        try {
          const response = await request.languageServiceSession.client.requestInlayHints({
            document: request.sourceDocument,
            range: request.sourceRange
          })
          return inlayHintsCache.remember({
            key: {
              uri: request.sourceDocument.uri,
              range
            },
            list: createMonacoInlayHints({
              response,
              inlayHintKinds: {
                type: monaco.languages.InlayHintKind.Type,
                parameter: monaco.languages.InlayHintKind.Parameter
              },
              createResource: (uri) => monaco.Uri.parse(uri)
            })
          })
        } catch (error) {
          reportLanguageServiceError('Source editor inlay hints failed', error)
          return (
            inlayHintsCache.restore({
              uri: request.sourceDocument.uri,
              range
            }) ?? emptyMonacoInlayHintList()
          )
        }
      },
      async resolveInlayHint(hint) {
        const lspHint = getMonacoInlayHintLspItem(hint)
        const languageServiceSession = languageServiceSessionRef.current
        const sourceDocument = sourceDocumentRef.current
        if (
          !lspHint ||
          !languageServiceSession ||
          !languageServiceSession.client.getState().openDocuments[sourceDocument.uri]
        ) {
          return hint
        }

        try {
          const response = await languageServiceSession.client.requestInlayHintResolve({
            hint: lspHint
          })
          return resolveMonacoInlayHint({
            hint: hint as MonacoInlayHint<monaco.languages.InlayHintKind, monaco.Uri>,
            response,
            inlayHintKinds: {
              type: monaco.languages.InlayHintKind.Type,
              parameter: monaco.languages.InlayHintKind.Parameter
            },
            createResource: (uri) => monaco.Uri.parse(uri)
          }) as monaco.languages.InlayHint
        } catch (error) {
          reportLanguageServiceError('Source editor inlay hint resolve failed', error)
          return hint
        }
      }
    }),
    monaco.languages.registerDefinitionProvider(languageId, {
      async provideDefinition(model, position) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestDefinition({
            document: request.sourceDocument,
            offset: request.offset
          })
          return createMonacoDefinitionLinks({
            response,
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          reportLanguageServiceError('Source editor definition failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerReferenceProvider(languageId, {
      async provideReferences(model, position, context) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestReferences({
            document: request.sourceDocument,
            offset: request.offset,
            includeDeclaration: context.includeDeclaration
          })
          return createMonacoReferenceLocations({
            response,
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          reportLanguageServiceError('Source editor references failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerDocumentSymbolProvider(languageId, {
      displayName: 'Tinymist',
      async provideDocumentSymbols(model) {
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestDocumentSymbols({
            document: request.sourceDocument
          })
          return createMonacoDocumentSymbols({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor document symbols failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerSelectionRangeProvider(languageId, {
      async provideSelectionRanges(model, positions) {
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestSelectionRanges({
            document: request.sourceDocument,
            offsets: positions.map((position) => model.getOffsetAt(position))
          })
          return createMonacoSelectionRanges({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor selection ranges failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerRenameProvider(languageId, {
      async resolveRenameLocation(model, position) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return createMonacoRenameRejection({
            position,
            reason: RENAME_NOT_READY_REASON
          })
        }

        try {
          const response = await request.languageServiceSession.client.requestPrepareRename({
            document: request.sourceDocument,
            offset: request.offset
          })
          const renameLocation = createMonacoPrepareRename({ response })
          if (!renameLocation) {
            return createMonacoRenameRejection({
              position,
              reason: RENAME_NOT_AVAILABLE_REASON
            })
          }

          return {
            range: renameLocation.range,
            text: renameLocation.placeholder ?? model.getValueInRange(renameLocation.range)
          }
        } catch (error) {
          reportLanguageServiceError('Source editor prepare rename failed', error)
          return createMonacoRenameRejection({
            position,
            reason: RENAME_PREPARE_FAILED_REASON
          })
        }
      },
      async provideRenameEdits(model, position, newName) {
        const request = await createMonacoLanguageFeatureRequest({
          model,
          position,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return createMonacoRenameEditRejection(RENAME_NOT_READY_REASON)
        }

        try {
          const response = await request.languageServiceSession.client.requestRename({
            document: request.sourceDocument,
            offset: request.offset,
            newName
          })
          return createMonacoWorkspaceEdit({
            edit: response,
            createResource: (uri) => monaco.Uri.parse(uri)
          }) ?? createMonacoRenameEditRejection()
        } catch (error) {
          reportLanguageServiceError('Source editor rename failed', error)
          return createMonacoRenameEditRejection()
        }
      }
    }),
    monaco.languages.registerDocumentFormattingEditProvider(languageId, {
      async provideDocumentFormattingEdits(_model, options) {
        const model = _model
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestFormatting({
            document: request.sourceDocument,
            options: createSourceEditorFormattingOptions(options)
          })
          return createMonacoTextEdits({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor formatting failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerDocumentRangeFormattingEditProvider(languageId, {
      async provideDocumentRangeFormattingEdits(model, range, options) {
        const request = await createMonacoLanguageFeatureRangeRequest({
          model,
          range,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return []
        }

        try {
          const response = await request.languageServiceSession.client.requestRangeFormatting({
            document: request.sourceDocument,
            range: request.sourceRange,
            options: createSourceEditorFormattingOptions(options)
          })
          return createMonacoTextEdits({ response })
        } catch (error) {
          reportLanguageServiceError('Source editor range formatting failed', error)
          return []
        }
      }
    }),
    monaco.languages.registerCodeActionProvider(languageId, {
      async provideCodeActions(model, range, context) {
        const request = await createMonacoLanguageFeatureRangeRequest({
          model,
          range,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return emptyMonacoCodeActionList()
        }

        try {
          const response = await request.languageServiceSession.client.requestCodeActions({
            document: request.sourceDocument,
            range: request.sourceRange,
            ...(context.only ? { only: [context.only] } : {}),
            ...(context.trigger ? { triggerKind: context.trigger as 1 | 2 } : {})
          })
          return createMonacoCodeActionList({
            response,
            createResource: (uri) => monaco.Uri.parse(uri)
          })
        } catch (error) {
          reportLanguageServiceError('Source editor code action failed', error)
          return emptyMonacoCodeActionList()
        }
      },
      async resolveCodeAction(action) {
        const lspAction = getMonacoCodeActionLspAction(action)
        const languageServiceSession = languageServiceSessionRef.current
        const sourceDocument = sourceDocumentRef.current
        if (
          !lspAction ||
          !languageServiceSession ||
          !languageServiceSession.client.getState().openDocuments[sourceDocument.uri]
        ) {
          return action
        }

        try {
          const response = await languageServiceSession.client.requestCodeActionResolve({
            action: lspAction
          })
          return resolveMonacoCodeAction({
            action: action as MonacoCodeAction<monaco.Uri>,
            response,
            createResource: (uri) => monaco.Uri.parse(uri)
          }) as monaco.languages.CodeAction
        } catch (error) {
          reportLanguageServiceError('Source editor code action resolve failed', error)
          return action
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
        const request = await createMonacoLanguageFeatureDocumentRequest({
          model,
          sourceDocument: sourceDocumentRef.current,
          languageServiceSession: languageServiceSessionRef.current
        })
        if (!request) {
          return null
        }
        const modelSnapshot = captureSemanticTokensModelSnapshot(model)
        if (!modelSnapshot) return null

        try {
          const response =
            typeof lastResultId === 'string' && lastResultId.length > 0
              ? await request.languageServiceSession.client.requestSemanticTokensFullDelta({
                  document: request.sourceDocument,
                  previousResultId: lastResultId
                })
              : await request.languageServiceSession.client.requestSemanticTokens({
                  document: request.sourceDocument
                })
          if (
            request.sourceDocument !== sourceDocumentRef.current ||
            request.languageServiceSession !== languageServiceSessionRef.current ||
            !isSemanticTokensModelSnapshotCurrent(model, modelSnapshot)
          ) return null
          return createMonacoSemanticTokens(response, { source: modelSnapshot.source })
        } catch (error) {
          reportLanguageServiceError('Source editor semantic tokens failed', error)
          return null
        }
      },
      releaseDocumentSemanticTokens() {}
    })
  ]
}
