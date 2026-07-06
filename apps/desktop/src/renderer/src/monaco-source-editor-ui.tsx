import { useEffect, useRef } from 'react'
import type { JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from './editor-state'
import {
  createMonacoDiagnosticHoverContents,
  createMonacoDiagnosticMarkerData,
  type MonacoDiagnosticMarkerData
} from './monaco-source-editor-diagnostics'
import {
  createMonacoInlayHintCache,
  createMonacoInlayHints,
  getMonacoInlayHintLspItem,
  resolveMonacoInlayHint,
  type MonacoInlayHint
} from './monaco-source-editor-inlay-hints'
import {
  createMonacoCodeActionList,
  getMonacoCodeActionLspAction,
  resolveMonacoCodeAction,
  type MonacoCodeAction
} from './monaco-source-editor-code-actions'
import {
  createMonacoColorPresentations,
  createMonacoCompletionList,
  createMonacoDefinitionLinks,
  createMonacoDocumentColors,
  createMonacoDocumentHighlights,
  createMonacoDocumentLinks,
  createMonacoDocumentSymbols,
  createMonacoFoldingRanges,
  createMonacoHover,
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
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES,
  createMonacoSemanticTokens
} from './source-editor-semantic-tokens'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import {
  createSourceEditorNativeSelection,
  type SourceEditorDocument
} from './source-editor-model'
import { isSameMonacoSourceEditorUri } from './source-editor-uri'
import {
  configureMonaco,
  TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
  TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS,
  TYLINA_TYPST_MONACO_THEME
} from './monaco-typst-config'

export interface MonacoSourceEditorProps {
  sourceDocument: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  isLanguageServiceDocumentSynced: boolean
  isActive: boolean
  onActivate: () => void
  onChange: (nextSource: string) => void
  onSelectSourceRange: (selection: SourceSelection) => void
}

export const SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER = 'tylina-source-editor-lsp'

export function MonacoSourceEditor({
  sourceDocument,
  source,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  isActive,
  onActivate,
  onChange,
  onSelectSourceRange
}: MonacoSourceEditorProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const activeRangeDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  const applyingExternalChangeRef = useRef(false)
  const sourceDocumentRef = useRef(sourceDocument)
  const diagnosticMarkersRef = useRef(diagnosticMarkers)
  const languageServiceSessionRef = useRef(languageServiceSession)
  const inlayHintsCacheRef =
    useRef(createMonacoInlayHintCache<monaco.languages.InlayHintKind, monaco.Uri>())
  sourceDocumentRef.current = sourceDocument
  diagnosticMarkersRef.current = diagnosticMarkers
  languageServiceSessionRef.current = languageServiceSession

  useEffect(() => {
    configureMonaco()

    const container = containerRef.current
    if (!container) {
      return
    }

    const uri = monaco.Uri.parse(sourceDocument.uri)
    const existingModel = monaco.editor.getModel(uri)
    const model =
      existingModel ?? monaco.editor.createModel(source, sourceDocument.languageId, uri)
    modelRef.current = model
    if (model.getValue() !== source) {
      model.setValue(source)
    }
    applyMonacoDiagnosticMarkers({
      model,
      sourceDocument,
      diagnosticMarkers
    })

    const editor = monaco.editor.create(container, {
      'semanticHighlighting.enabled': true,
      automaticLayout: true,
      fontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
      fontSize: 13,
      lineNumbers: 'on',
      minimap: { enabled: false },
      model,
      overviewRulerLanes: 0,
      quickSuggestions: {
        comments: false,
        other: true,
        strings: true
      },
      renderLineHighlight: 'line',
      scrollbar: {
        alwaysConsumeMouseWheel: false,
        horizontalScrollbarSize: 6,
        horizontalSliderSize: 6,
        useShadows: false,
        verticalScrollbarSize: 6,
        verticalSliderSize: 6
      },
      scrollBeyondLastLine: false,
      suggestOnTriggerCharacters: true,
      tabSize: 2,
      theme: TYLINA_TYPST_MONACO_THEME,
      wordBasedSuggestions: 'off',
      wordWrap: 'on'
    })
    editorRef.current = editor
    const activeRangeDecorations = editor.createDecorationsCollection()
    activeRangeDecorationsRef.current = activeRangeDecorations

    const disposables = [
      editor.onDidFocusEditorText(onActivate),
      editor.onMouseDown(onActivate),
      editor.onDidChangeModelContent(() => {
        if (applyingExternalChangeRef.current) {
          return
        }

        onChange(model.getValue())
      }),
      editor.onDidChangeCursorSelection(() => {
        if (applyingExternalChangeRef.current) {
          return
        }

        onSelectSourceRange(createSourceSelectionFromMonacoSelection(model, editor.getSelection()))
      })
    ]

    applyMonacoSourceSelection({
      editor,
      model,
      sourceSelection,
      isActive,
      activeRangeDecorations,
      applyingExternalChangeRef
    })

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
      monaco.editor.setModelMarkers(model, SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER, [])
      activeRangeDecorations.clear()
      editor.dispose()
      editorRef.current = null
      if (activeRangeDecorationsRef.current === activeRangeDecorations) {
        activeRangeDecorationsRef.current = null
      }
      if (!existingModel) {
        model.dispose()
      }
      if (modelRef.current === model) {
        modelRef.current = null
      }
    }
  }, [sourceDocument.uri])

  useEffect(() => {
    const model = modelRef.current
    if (!model || model.getValue() === source) {
      return
    }

    runMonacoExternalSync(applyingExternalChangeRef, () => {
      model.setValue(source)
    })
  }, [source])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (!editor || !model) {
      return
    }

    applyMonacoSourceSelection({
      editor,
      model,
      sourceSelection,
      isActive,
      activeRangeDecorations: activeRangeDecorationsRef.current,
      applyingExternalChangeRef
    })
  }, [isActive, sourceSelection?.start, sourceSelection?.end])

  useEffect(() => {
    const model = modelRef.current
    if (!model) {
      return
    }

    applyMonacoDiagnosticMarkers({
      model,
      sourceDocument,
      diagnosticMarkers
    })
  }, [sourceDocument.uri, diagnosticMarkers])

  useEffect(() => {
    configureMonaco()

    if (!languageServiceSession) {
      return
    }

    const disposables = [
      monaco.languages.registerCompletionItemProvider(sourceDocument.languageId, {
        triggerCharacters: TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
        async provideCompletionItems(model, position, context) {
          const request = createMonacoLanguageFeatureRequest({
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
                insertAsSnippet:
                  monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
              }
            })
          } catch (error) {
            console.error('Source editor completion failed', error)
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
            !languageServiceSession.client.getState().openDocuments[sourceDocument.uri]
          ) {
            return item
          }

          try {
            const response =
              await languageServiceSession.client.requestCompletionItemResolve({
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
                insertAsSnippet:
                  monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
              }
            }) as monaco.languages.CompletionItem
          } catch (error) {
            console.error('Source editor completion resolve failed', error)
            return item
          }
        }
      }),
      monaco.languages.registerHoverProvider(sourceDocument.languageId, {
        async provideHover(model, position) {
          const request = createMonacoLanguageFeatureRequest({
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
            console.error('Source editor hover failed', error)
            return createSourceEditorHover({
              response: null,
              diagnosticMarkers: diagnosticMarkersRef.current,
              offset: request.offset,
              uri: request.sourceDocument.uri
            })
          }
        }
      }),
      monaco.languages.registerSignatureHelpProvider(sourceDocument.languageId, {
        signatureHelpTriggerCharacters: TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS,
        async provideSignatureHelp(model, position) {
          const request = createMonacoLanguageFeatureRequest({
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
            console.error('Source editor signature help failed', error)
            return null
          }
        }
      }),
      monaco.languages.registerDocumentHighlightProvider(sourceDocument.languageId, {
        async provideDocumentHighlights(model, position) {
          const request = createMonacoLanguageFeatureRequest({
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
            console.error('Source editor document highlights failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerLinkProvider(sourceDocument.languageId, {
        async provideLinks(model) {
          const request = createMonacoLanguageFeatureDocumentRequest({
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
            console.error('Source editor document links failed', error)
            return { links: [] }
          }
        }
      }),
      monaco.languages.registerFoldingRangeProvider(sourceDocument.languageId, {
        async provideFoldingRanges(model) {
          const request = createMonacoLanguageFeatureDocumentRequest({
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
            console.error('Source editor folding ranges failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerColorProvider(sourceDocument.languageId, {
        async provideDocumentColors(model) {
          const request = createMonacoLanguageFeatureDocumentRequest({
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
            console.error('Source editor document colors failed', error)
            return []
          }
        },
        async provideColorPresentations(model, colorInfo) {
          const request = createMonacoLanguageFeatureRangeRequest({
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
            console.error('Source editor color presentations failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerInlayHintsProvider(sourceDocument.languageId, {
        async provideInlayHints(model, range) {
          const request = createMonacoLanguageFeatureRangeRequest({
            model,
            range,
            sourceDocument: sourceDocumentRef.current,
            languageServiceSession: languageServiceSessionRef.current
          })
          if (!request) {
            return (
              inlayHintsCacheRef.current.restore({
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
            return inlayHintsCacheRef.current.remember({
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
            console.error('Source editor inlay hints failed', error)
            return (
              inlayHintsCacheRef.current.restore({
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
            console.error('Source editor inlay hint resolve failed', error)
            return hint
          }
        }
      }),
      monaco.languages.registerDefinitionProvider(sourceDocument.languageId, {
        async provideDefinition(model, position) {
          const request = createMonacoLanguageFeatureRequest({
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
            console.error('Source editor definition failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerReferenceProvider(sourceDocument.languageId, {
        async provideReferences(model, position, context) {
          const request = createMonacoLanguageFeatureRequest({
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
            console.error('Source editor references failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerDocumentSymbolProvider(sourceDocument.languageId, {
        displayName: 'Tinymist',
        async provideDocumentSymbols(model) {
          const request = createMonacoLanguageFeatureDocumentRequest({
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
            console.error('Source editor document symbols failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerSelectionRangeProvider(sourceDocument.languageId, {
        async provideSelectionRanges(model, positions) {
          const request = createMonacoLanguageFeatureDocumentRequest({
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
            console.error('Source editor selection ranges failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerRenameProvider(sourceDocument.languageId, {
        async resolveRenameLocation(model, position) {
          const request = createMonacoLanguageFeatureRequest({
            model,
            position,
            sourceDocument: sourceDocumentRef.current,
            languageServiceSession: languageServiceSessionRef.current
          })
          if (!request) {
            return null
          }

          try {
            const response = await request.languageServiceSession.client.requestPrepareRename({
              document: request.sourceDocument,
              offset: request.offset
            })
            const renameLocation = createMonacoPrepareRename({ response })
            if (!renameLocation) {
              return null
            }

            return {
              range: renameLocation.range,
              text: renameLocation.placeholder ?? model.getValueInRange(renameLocation.range)
            }
          } catch (error) {
            console.error('Source editor prepare rename failed', error)
            return null
          }
        },
        async provideRenameEdits(model, position, newName) {
          const request = createMonacoLanguageFeatureRequest({
            model,
            position,
            sourceDocument: sourceDocumentRef.current,
            languageServiceSession: languageServiceSessionRef.current
          })
          if (!request) {
            return null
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
            })
          } catch (error) {
            console.error('Source editor rename failed', error)
            return null
          }
        }
      }),
      monaco.languages.registerDocumentFormattingEditProvider(sourceDocument.languageId, {
        async provideDocumentFormattingEdits(_model, options) {
          const model = _model
          const request = createMonacoLanguageFeatureDocumentRequest({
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
            console.error('Source editor formatting failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerDocumentRangeFormattingEditProvider(sourceDocument.languageId, {
        async provideDocumentRangeFormattingEdits(model, range, options) {
          const request = createMonacoLanguageFeatureRangeRequest({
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
            console.error('Source editor range formatting failed', error)
            return []
          }
        }
      }),
      monaco.languages.registerCodeActionProvider(sourceDocument.languageId, {
        async provideCodeActions(model, range, context) {
          const request = createMonacoLanguageFeatureRangeRequest({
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
            console.error('Source editor code action failed', error)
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
            console.error('Source editor code action resolve failed', error)
            return action
          }
        }
      }),
      monaco.languages.registerDocumentSemanticTokensProvider(sourceDocument.languageId, {
        getLegend() {
          return {
            tokenModifiers: [...TINYMIST_SEMANTIC_TOKEN_MODIFIERS],
            tokenTypes: [...TINYMIST_SEMANTIC_TOKEN_TYPES]
          }
        },
        async provideDocumentSemanticTokens(model, lastResultId) {
          const request = createMonacoLanguageFeatureDocumentRequest({
            model,
            sourceDocument: sourceDocumentRef.current,
            languageServiceSession: languageServiceSessionRef.current
          })
          if (!request) {
            return null
          }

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
            return createMonacoSemanticTokens(response, { source: model.getValue() })
          } catch (error) {
            console.error('Source editor semantic tokens failed', error)
            return null
          }
        },
        releaseDocumentSemanticTokens() {}
      })
    ]

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
    }
  }, [languageServiceSession, sourceDocument.languageId])

  return <div ref={containerRef} className="monacoSourceEditor" data-testid="monaco-source-editor" />
}

function applyMonacoSourceSelection({
  editor,
  model,
  sourceSelection,
  isActive,
  activeRangeDecorations,
  applyingExternalChangeRef
}: {
  editor: monaco.editor.IStandaloneCodeEditor
  model: monaco.editor.ITextModel
  sourceSelection: SourceSelection | null
  isActive: boolean
  activeRangeDecorations: monaco.editor.IEditorDecorationsCollection | null
  applyingExternalChangeRef: { current: boolean }
}): void {
  applyMonacoActiveSourceRangeDecoration({
    model,
    sourceSelection,
    isActive,
    activeRangeDecorations
  })

  if (!sourceSelection) {
    return
  }

  const revealSelection = createMonacoSelectionFromSourceSelection(model, sourceSelection)
  const nativeSourceSelection = createSourceEditorNativeSelection({
    sourceSelection,
    isActive
  })
  runMonacoExternalSync(applyingExternalChangeRef, () => {
    if (nativeSourceSelection) {
      editor.setSelection(createMonacoSelectionFromSourceSelection(model, nativeSourceSelection))
    }
    editor.revealRangeInCenterIfOutsideViewport(revealSelection)
    if (isActive) {
      editor.focus()
    }
  })
}

function applyMonacoActiveSourceRangeDecoration({
  model,
  sourceSelection,
  isActive,
  activeRangeDecorations
}: {
  model: monaco.editor.ITextModel
  sourceSelection: SourceSelection | null
  isActive: boolean
  activeRangeDecorations: monaco.editor.IEditorDecorationsCollection | null
}): void {
  if (!activeRangeDecorations || !sourceSelection || isActive) {
    activeRangeDecorations?.clear()
    return
  }

  activeRangeDecorations.set(
    createMonacoActiveSourceRangeDecorations({
      model,
      sourceSelection
    })
  )
}

function createMonacoActiveSourceRangeDecorations({
  model,
  sourceSelection
}: {
  model: monaco.editor.ITextModel
  sourceSelection: SourceSelection
}): monaco.editor.IModelDeltaDecoration[] {
  const range = createMonacoSelectionFromSourceSelection(model, sourceSelection)
  if (sourceSelection.start === sourceSelection.end) {
    return [
      {
        range,
        options: {
          className: 'tylinaInactiveSourceCaret',
          showIfCollapsed: true,
          zIndex: 10
        }
      }
    ]
  }

  return [
    {
      range,
      options: {
        className: 'tylinaActiveSourceRangeLine',
        inlineClassName: 'tylinaActiveSourceRange',
        shouldFillLineOnLineBreak: true
      }
    }
  ]
}

function applyMonacoDiagnosticMarkers({
  model,
  sourceDocument,
  diagnosticMarkers
}: {
  model: monaco.editor.ITextModel
  sourceDocument: SourceEditorDocument
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
}): void {
  monaco.editor.setModelMarkers(
    model,
    SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER,
    createMonacoDiagnosticMarkerData({
      model,
      markers: diagnosticMarkers,
      uri: sourceDocument.uri,
      severity: {
        error: monaco.MarkerSeverity.Error,
        warning: monaco.MarkerSeverity.Warning,
        information: monaco.MarkerSeverity.Info,
        hint: monaco.MarkerSeverity.Hint
      }
    }).map(createMonacoMarkerData)
  )
}

function createMonacoMarkerData(
  marker: MonacoDiagnosticMarkerData
): monaco.editor.IMarkerData {
  return {
    ...marker,
    code: marker.code === undefined ? undefined : String(marker.code)
  }
}

function createMonacoLanguageFeatureDocumentRequest({
  model,
  sourceDocument,
  languageServiceSession
}: {
  model: monaco.editor.ITextModel
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): {
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession
} | null {
  if (
    !languageServiceSession ||
    !isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)
  ) {
    return null
  }

  if (!languageServiceSession.client.getState().openDocuments[sourceDocument.uri]) {
    return null
  }

  return {
    sourceDocument,
    languageServiceSession
  }
}

function createMonacoLanguageFeatureRequest({
  model,
  position,
  sourceDocument,
  languageServiceSession
}: {
  model: monaco.editor.ITextModel
  position: monaco.Position
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): {
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession
  offset: number
} | null {
  if (
    !languageServiceSession ||
    !isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)
  ) {
    return null
  }

  if (!languageServiceSession.client.getState().openDocuments[sourceDocument.uri]) {
    return null
  }

  return {
    sourceDocument,
    languageServiceSession,
    offset: model.getOffsetAt(position)
  }
}

function createMonacoLanguageFeatureRangeRequest({
  model,
  range,
  sourceDocument,
  languageServiceSession
}: {
  model: monaco.editor.ITextModel
  range: monaco.IRange
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): {
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession
  sourceRange: SourceSelection
} | null {
  if (
    !languageServiceSession ||
    !isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)
  ) {
    return null
  }

  if (!languageServiceSession.client.getState().openDocuments[sourceDocument.uri]) {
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
    sourceDocument,
    languageServiceSession,
    sourceRange: {
      start: Math.min(start, end),
      end: Math.max(start, end)
    }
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

function emptyMonacoCodeActionList(): monaco.languages.CodeActionList {
  return {
    actions: [],
    dispose() {}
  }
}

function emptyMonacoInlayHintList(): monaco.languages.InlayHintList {
  return {
    hints: [],
    dispose() {}
  }
}

function createSourceEditorHover({
  response,
  diagnosticMarkers,
  offset,
  uri
}: {
  response: unknown
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  offset: number
  uri: string
}): monaco.languages.Hover | null {
  const diagnosticContents = createMonacoDiagnosticHoverContents({
    markers: diagnosticMarkers,
    offset,
    uri
  })
  const lspHover = createMonacoHover({
    response,
    range: undefined
  })
  const contents = [...diagnosticContents, ...(lspHover?.contents ?? [])]
  if (contents.length === 0) {
    return null
  }

  return {
    contents,
    ...(lspHover?.range ? { range: lspHover.range } : {})
  }
}

function runMonacoExternalSync(
  applyingExternalChangeRef: { current: boolean },
  syncEditor: () => void
): void {
  applyingExternalChangeRef.current = true
  try {
    syncEditor()
  } finally {
    applyingExternalChangeRef.current = false
  }
}

function createMonacoSelectionFromSourceSelection(
  model: monaco.editor.ITextModel,
  sourceSelection: SourceSelection
): monaco.Selection {
  const start = model.getPositionAt(clampSourceOffset(sourceSelection.start, model))
  const end = model.getPositionAt(clampSourceOffset(sourceSelection.end, model))
  return new monaco.Selection(
    start.lineNumber,
    start.column,
    end.lineNumber,
    end.column
  )
}

function createSourceSelectionFromMonacoSelection(
  model: monaco.editor.ITextModel,
  selection: monaco.Selection | null
): SourceSelection {
  if (!selection) {
    const offset = model.getOffsetAt(model.getPositionAt(0))
    return { start: offset, end: offset }
  }

  const start = model.getOffsetAt({
    lineNumber: selection.startLineNumber,
    column: selection.startColumn
  })
  const end = model.getOffsetAt({
    lineNumber: selection.endLineNumber,
    column: selection.endColumn
  })

  return {
    start: Math.min(start, end),
    end: Math.max(start, end)
  }
}

function clampSourceOffset(offset: number, model: monaco.editor.ITextModel): number {
  return Math.max(0, Math.min(offset, model.getValueLength()))
}
