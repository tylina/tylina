import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createMonacoDiagnosticHoverContents } from './monaco-source-editor-diagnostics'
import {
  createMonacoCodeActionList,
  createMonacoColorPresentations,
  createMonacoCompletionList,
  createMonacoDefinitionLinks,
  createMonacoDocumentColors,
  createMonacoDocumentHighlights,
  createMonacoDocumentLinks,
  createMonacoDocumentSymbols,
  createMonacoHover,
  createMonacoInlayHints,
  createMonacoPrepareRename,
  createMonacoReferenceLocations,
  createMonacoSelectionRanges,
  createMonacoSignatureHelp,
  createMonacoTextEdits,
  createMonacoWorkspaceEdit,
  getMonacoCompletionLspItem,
  resolveMonacoCompletionSuggestion,
  type MonacoCompletionSuggestion
} from './monaco-source-editor-language-features'
import { createSourceEditorFormattingOptions } from './monaco-source-editor-formatting'
import {
  TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
  TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS
} from './monaco-typst-config'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import {
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES,
  createMonacoSemanticTokens
} from './source-editor-semantic-tokens'
import {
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

export function registerSourceLensMonacoLanguageProviders({
  modelRef,
  languageContextRef,
  languageServiceSessionRef,
  diagnosticMarkersRef
}: {
  modelRef: { current: monaco.editor.ITextModel | null }
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: { current: SourceEditorLanguageServiceSession | null }
  diagnosticMarkersRef: { current: SourceEditorDiagnosticMarker[] }
}) {
  return [
    monaco.languages.registerCompletionItemProvider('typst', {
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
    monaco.languages.registerHoverProvider('typst', {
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
    monaco.languages.registerSignatureHelpProvider('typst', {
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
    monaco.languages.registerDocumentHighlightProvider('typst', {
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
    monaco.languages.registerLinkProvider('typst', {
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
    monaco.languages.registerColorProvider('typst', {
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
    monaco.languages.registerDocumentFormattingEditProvider('typst', {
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
    monaco.languages.registerDocumentRangeFormattingEditProvider('typst', {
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
    monaco.languages.registerCodeActionProvider('typst', {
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
      }
    }),
    monaco.languages.registerDefinitionProvider('typst', {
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
    monaco.languages.registerReferenceProvider('typst', {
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
    monaco.languages.registerDocumentSymbolProvider('typst', {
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
    monaco.languages.registerRenameProvider('typst', {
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
    monaco.languages.registerSelectionRangeProvider('typst', {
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
    monaco.languages.registerInlayHintsProvider('typst', {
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
          return createMonacoInlayHints({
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
        } catch (error) {
          console.error('Source lens inlay hints failed', error)
          return emptySourceLensMonacoInlayHintList()
        }
      }
    }),
    monaco.languages.registerDocumentSemanticTokensProvider('typst', {
      getLegend() {
        return {
          tokenModifiers: [...TINYMIST_SEMANTIC_TOKEN_MODIFIERS],
          tokenTypes: [...TINYMIST_SEMANTIC_TOKEN_TYPES]
        }
      },
      async provideDocumentSemanticTokens(model) {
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
          const response = await session.client.requestSemanticTokens({
            document: context.document
          })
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

function createSourceLensHover({
  response,
  model,
  context,
  diagnosticMarkers,
  localOffset
}: {
  response: unknown
  model: monaco.editor.ITextModel
  context: SourceLensLanguageContext
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  localOffset: number
}): monaco.languages.Hover | null {
  const lensUri = model.uri.toString()
  const localizedDiagnosticMarkers = localizeSourceLensDiagnosticMarkers({
    context,
    lensUri,
    markers: diagnosticMarkers
  })
  const diagnosticContents = createMonacoDiagnosticHoverContents({
    markers: localizedDiagnosticMarkers,
    offset: localOffset,
    uri: lensUri
  })
  const lspHover = createMonacoHover({ response, range: undefined })
  const contents = [...diagnosticContents, ...(lspHover?.contents ?? [])]
  if (contents.length === 0) {
    return null
  }

  return {
    contents,
    ...(lspHover?.range ? { range: lspHover.range } : {})
  }
}

function createSourceEditorCompletionContextFromMonaco(
  context: monaco.languages.CompletionContext
): { triggerKind: 1 | 2 | 3; triggerCharacter?: string } {
  switch (context.triggerKind) {
    case monaco.languages.CompletionTriggerKind.Invoke:
      return { triggerKind: 1 }
    case monaco.languages.CompletionTriggerKind.TriggerCharacter:
      return {
        triggerKind: 2,
        ...(typeof context.triggerCharacter === 'string' && context.triggerCharacter.length > 0
          ? { triggerCharacter: context.triggerCharacter }
          : {})
      }
    case monaco.languages.CompletionTriggerKind.TriggerForIncompleteCompletions:
      return { triggerKind: 3 }
    default:
      return { triggerKind: 1 }
  }
}

function createSourceLensLanguageFeatureRequest({
  model,
  modelRef,
  position,
  languageContextRef,
  languageServiceSessionRef
}: {
  model: monaco.editor.ITextModel
  modelRef: { current: monaco.editor.ITextModel | null }
  position: monaco.Position
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: {
    current: SourceEditorLanguageServiceSession | null
  }
}): {
  context: SourceLensLanguageContext
  session: SourceEditorLanguageServiceSession
  sourceOffset: number
} | null {
  if (model !== modelRef.current) {
    return null
  }

  const context = languageContextRef.current
  const session = languageServiceSessionRef.current
  if (
    !context ||
    !session ||
    !session.client.getState().openDocuments[context.document.uri]
  ) {
    return null
  }

  const localOffset = model.getOffsetAt(position)
  const sourceOffset = context.toSourceSelection({
    start: localOffset,
    end: localOffset
  }).start

  return {
    context,
    session,
    sourceOffset
  }
}

function createSourceLensLanguageFeatureRangeRequest({
  model,
  modelRef,
  range,
  languageContextRef,
  languageServiceSessionRef
}: {
  model: monaco.editor.ITextModel
  modelRef: { current: monaco.editor.ITextModel | null }
  range: monaco.IRange
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: {
    current: SourceEditorLanguageServiceSession | null
  }
}): {
  context: SourceLensLanguageContext
  session: SourceEditorLanguageServiceSession
  sourceRange: { start: number; end: number }
} | null {
  if (model !== modelRef.current) {
    return null
  }

  const context = languageContextRef.current
  const session = languageServiceSessionRef.current
  if (
    !context ||
    !session ||
    !session.client.getState().openDocuments[context.document.uri]
  ) {
    return null
  }

  const start = model.getOffsetAt({
    lineNumber: range.startLineNumber,
    column: range.startColumn
  })
  const end = model.getOffsetAt({
    lineNumber: range.endLineNumber,
    column: range.endColumn
  })

  return {
    context,
    session,
    sourceRange: context.toSourceSelection({
      start: Math.min(start, end),
      end: Math.max(start, end)
    })
  }
}

function createSourceLensLanguageFeatureDocumentRequest({
  model,
  modelRef,
  languageContextRef,
  languageServiceSessionRef
}: {
  model: monaco.editor.ITextModel
  modelRef: { current: monaco.editor.ITextModel | null }
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: {
    current: SourceEditorLanguageServiceSession | null
  }
}): {
  context: SourceLensLanguageContext
  session: SourceEditorLanguageServiceSession
} | null {
  if (model !== modelRef.current) {
    return null
  }

  const context = languageContextRef.current
  const session = languageServiceSessionRef.current
  if (
    !context ||
    !session ||
    !session.client.getState().openDocuments[context.document.uri]
  ) {
    return null
  }

  return {
    context,
    session
  }
}

function emptySourceLensMonacoInlayHintList(): monaco.languages.InlayHintList {
  return {
    hints: [],
    dispose() {}
  }
}

function emptySourceLensMonacoCodeActionList(): monaco.languages.CodeActionList {
  return {
    actions: [],
    dispose() {}
  }
}

function createMonacoCompletionRange(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): monaco.Range {
  const word = model.getWordUntilPosition(position)
  return new monaco.Range(
    position.lineNumber,
    word.startColumn,
    position.lineNumber,
    word.endColumn
  )
}
