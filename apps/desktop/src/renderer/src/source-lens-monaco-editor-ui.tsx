import { useEffect, useRef } from 'react'
import type { CSSProperties, JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  createMonacoDiagnosticHoverContents,
  createMonacoDiagnosticMarkerData
} from './monaco-source-editor-diagnostics'
import {
  createMonacoCompletionList,
  createMonacoDocumentHighlights,
  createMonacoDocumentLinks,
  createMonacoHover,
  createMonacoInlayHints,
  createMonacoSignatureHelp,
  getMonacoCompletionLspItem,
  resolveMonacoCompletionSuggestion,
  type MonacoCompletionSuggestion
} from './monaco-source-editor-language-features'
import {
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES,
  createMonacoSemanticTokens
} from './source-editor-semantic-tokens'
import {
  configureMonaco,
  TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
  TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS,
  TYLINA_TYPST_MONACO_THEME
} from './monaco-typst-config'
import type { DocumentArrowDirection } from './editor-state'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import {
  localizeSourceLensCompletionResponse,
  localizeSourceLensDiagnosticMarkers,
  localizeSourceLensDocumentHighlightsResponse,
  localizeSourceLensDocumentLinksResponse,
  localizeSourceLensInlayHintsResponse,
  localizeSourceLensSemanticTokensResponse,
  type SourceLensLanguageContext
} from './source-lens-language-context'
import {
  applySourceLensTextInput,
  createSourceLensEnterKeyIntent,
  shouldFinishSourceLensOnBoundaryArrow,
  type SourceLensTextSelection
} from './source-lens'

export interface SourceLensMonacoEditorProps {
  value: string
  rowCount: number
  initialSelection?: SourceLensTextSelection
  shouldFocus: boolean
  languageContext: SourceLensLanguageContext | null
  languageServiceSession: SourceEditorLanguageServiceSession | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  canCommit: boolean
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  onRequestFinish: (direction?: DocumentArrowDirection) => void
}

let sourceLensMonacoModelId = 0

export function SourceLensMonacoEditor({
  value,
  rowCount,
  initialSelection,
  shouldFocus,
  languageContext,
  languageServiceSession,
  diagnosticMarkers,
  canCommit,
  onChange,
  onCommit,
  onCancel,
  onRequestFinish
}: SourceLensMonacoEditorProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const applyingExternalChangeRef = useRef(false)
  const pendingSelectionRef = useRef<SourceLensTextSelection | null>(null)
  const languageContextRef = useRef<SourceLensLanguageContext | null>(languageContext)
  const diagnosticMarkersRef = useRef(diagnosticMarkers)
  const languageServiceSessionRef =
    useRef<SourceEditorLanguageServiceSession | null>(languageServiceSession)
  const canCommitRef = useRef(canCommit)
  const onChangeRef = useRef(onChange)
  const onCommitRef = useRef(onCommit)
  const onCancelRef = useRef(onCancel)
  const onRequestFinishRef = useRef(onRequestFinish)
  const modelUriRef = useRef<string | null>(null)

  languageContextRef.current = languageContext
  diagnosticMarkersRef.current = diagnosticMarkers
  languageServiceSessionRef.current = languageServiceSession
  canCommitRef.current = canCommit
  onChangeRef.current = onChange
  onCommitRef.current = onCommit
  onCancelRef.current = onCancel
  onRequestFinishRef.current = onRequestFinish

  useEffect(() => {
    configureMonaco()

    const container = containerRef.current
    if (!container) {
      return
    }

    if (!modelUriRef.current) {
      sourceLensMonacoModelId += 1
      modelUriRef.current = `inmemory://tylina/source-lens/${sourceLensMonacoModelId}.typ`
    }

    const model = monaco.editor.createModel(
      value,
      'typst',
      monaco.Uri.parse(modelUriRef.current)
    )
    modelRef.current = model
    const editor = monaco.editor.create(container, {
      'semanticHighlighting.enabled': true,
      automaticLayout: true,
      contextmenu: false,
      fixedOverflowWidgets: true,
      folding: false,
      fontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
      fontSize: 13,
      glyphMargin: false,
      lineDecorationsWidth: 0,
      lineNumbers: 'off',
      lineNumbersMinChars: 0,
      minimap: { enabled: false },
      model,
      overviewRulerLanes: 0,
      padding: { top: 5, bottom: 5 },
      quickSuggestions: {
        comments: false,
        other: true,
        strings: true
      },
      renderLineHighlight: 'none',
      scrollbar: {
        alwaysConsumeMouseWheel: false,
        horizontalScrollbarSize: 4,
        horizontalSliderSize: 4,
        useShadows: false,
        verticalScrollbarSize: 4,
        verticalSliderSize: 4
      },
      scrollBeyondLastLine: false,
      suggestOnTriggerCharacters: true,
      tabSize: 2,
      theme: TYLINA_TYPST_MONACO_THEME,
      wordBasedSuggestions: 'off',
      wordWrap: 'on'
    })
    editorRef.current = editor

    const disposables = [
      editor.onDidChangeModelContent(() => {
        if (!applyingExternalChangeRef.current) {
          onChangeRef.current(model.getValue())
        }
      }),
      editor.onKeyDown((event) => {
        event.stopPropagation()
        const browserEvent = event.browserEvent
        const key = browserEvent.key
        if (key === 'Escape') {
          event.preventDefault()
          onCancelRef.current()
          return
        }

        if (
          (key === 'ArrowLeft' ||
            key === 'ArrowRight' ||
            key === 'ArrowUp' ||
            key === 'ArrowDown') &&
          shouldFinishSourceLensOnBoundaryArrow({
            value: model.getValue(),
            selection: createSourceLensSelectionFromMonacoSelection(
              model,
              editor.getSelection()
            ),
            key
          })
        ) {
          event.preventDefault()
          onRequestFinishRef.current(createSourceLensBoundaryFinishDirection(key))
          return
        }

        if (key !== 'Enter') {
          return
        }

        event.preventDefault()
        const sourceLensEnterIntent = createSourceLensEnterKeyIntent({
          key,
          altKey: browserEvent.altKey,
          ctrlKey: browserEvent.ctrlKey,
          metaKey: browserEvent.metaKey,
          shiftKey: browserEvent.shiftKey
        })

        if (sourceLensEnterIntent === 'insert-newline') {
          const nextInput = applySourceLensTextInput({
            value: model.getValue(),
            selection: createSourceLensSelectionFromMonacoSelection(
              model,
              editor.getSelection()
            ),
            text: '\n'
          })
          pendingSelectionRef.current = nextInput.selection
          onChangeRef.current(nextInput.value)
          return
        }

        if (sourceLensEnterIntent === 'commit' && canCommitRef.current) {
          onCommitRef.current()
        }
      })
    ]

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
      monaco.editor.setModelMarkers(model, SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER, [])
      editor.dispose()
      model.dispose()
      editorRef.current = null
      modelRef.current = null
    }
  }, [])

  useEffect(() => {
    const model = modelRef.current
    if (!model || model.getValue() === value) {
      return
    }

    applyingExternalChangeRef.current = true
    try {
      model.setValue(value)
    } finally {
      applyingExternalChangeRef.current = false
    }
  }, [value])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    const selection = pendingSelectionRef.current
    if (!editor || !model || !selection) {
      return
    }

    pendingSelectionRef.current = null
    editor.setSelection(createMonacoSelectionFromSourceLensSelection(model, selection))
  }, [value])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (!editor || !model || !shouldFocus) {
      return
    }

    editor.focus()
    if (initialSelection) {
      editor.setSelection(createMonacoSelectionFromSourceLensSelection(model, initialSelection))
      return
    }

    editor.setSelection(
      createMonacoSelectionFromSourceLensSelection(model, {
        start: 0,
        end: model.getValueLength()
      })
    )
  }, [initialSelection?.end, initialSelection?.start, shouldFocus])

  useEffect(() => {
    const model = modelRef.current
    if (!model) {
      return
    }

    applySourceLensDiagnosticMarkers({
      model,
      context: languageContext,
      diagnosticMarkers
    })
  }, [diagnosticMarkers, languageContext])

  useEffect(() => {
    configureMonaco()

    const disposables = [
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
                insertAsSnippet:
                  monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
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
                insertAsSnippet:
                  monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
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

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
    }
  }, [])

  return (
    <div
      className="sourceLensMonacoEditor"
      data-testid="source-lens-monaco-editor"
      data-source-lens-rows={rowCount}
      ref={containerRef}
      style={{ '--source-lens-rows': String(rowCount) } as CSSProperties}
    />
  )
}

const SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER = 'tylina-source-lens-lsp'

function applySourceLensDiagnosticMarkers({
  model,
  context,
  diagnosticMarkers
}: {
  model: monaco.editor.ITextModel
  context: SourceLensLanguageContext | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
}): void {
  if (!context) {
    monaco.editor.setModelMarkers(model, SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER, [])
    return
  }

  const markers = localizeSourceLensDiagnosticMarkers({
    context,
    lensUri: model.uri.toString(),
    markers: diagnosticMarkers
  })

  monaco.editor.setModelMarkers(
    model,
    SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER,
    createMonacoDiagnosticMarkerData({
      model,
      markers,
      severity: {
        error: monaco.MarkerSeverity.Error,
        warning: monaco.MarkerSeverity.Warning,
        information: monaco.MarkerSeverity.Info,
        hint: monaco.MarkerSeverity.Hint
      },
      uri: model.uri.toString()
    }).map((marker) => ({
      ...marker,
      code: marker.code === undefined ? undefined : String(marker.code)
    }))
  )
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

function createSourceLensSelectionFromMonacoSelection(
  model: monaco.editor.ITextModel,
  selection: monaco.Selection | null
): SourceLensTextSelection {
  if (!selection) {
    return { start: 0, end: 0 }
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

function createMonacoSelectionFromSourceLensSelection(
  model: monaco.editor.ITextModel,
  selection: SourceLensTextSelection
): monaco.Selection {
  const start = model.getPositionAt(clampTextOffset(selection.start, model.getValueLength()))
  const end = model.getPositionAt(clampTextOffset(selection.end, model.getValueLength()))
  return new monaco.Selection(
    start.lineNumber,
    start.column,
    end.lineNumber,
    end.column
  )
}

function createSourceLensBoundaryFinishDirection(
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
): DocumentArrowDirection {
  switch (key) {
    case 'ArrowLeft':
      return 'left'
    case 'ArrowRight':
      return 'right'
    case 'ArrowUp':
      return 'up'
    case 'ArrowDown':
      return 'down'
  }
}

function clampTextOffset(offset: number, length: number): number {
  if (!Number.isFinite(offset)) {
    return 0
  }
  return Math.max(0, Math.min(Math.trunc(offset), length))
}
