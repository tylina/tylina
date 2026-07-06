import { useEffect, useRef } from 'react'
import type { CSSProperties, JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createMonacoCompletionList } from './monaco-source-editor-language-features'
import {
  configureMonaco,
  TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
  TYLINA_TYPST_MONACO_THEME
} from './monaco-typst-config'
import type { DocumentArrowDirection } from './editor-state'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import {
  localizeSourceLensCompletionResponse,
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
  const languageServiceSessionRef =
    useRef<SourceEditorLanguageServiceSession | null>(languageServiceSession)
  const canCommitRef = useRef(canCommit)
  const onChangeRef = useRef(onChange)
  const onCommitRef = useRef(onCommit)
  const onCancelRef = useRef(onCancel)
  const onRequestFinishRef = useRef(onRequestFinish)
  const modelUriRef = useRef<string | null>(null)

  languageContextRef.current = languageContext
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
    configureMonaco()

    const disposable = monaco.languages.registerCompletionItemProvider('typst', {
      triggerCharacters: TINYMIST_COMPLETION_TRIGGER_CHARACTERS,
      async provideCompletionItems(model, position, completionContext) {
        if (model !== modelRef.current) {
          return { suggestions: [] }
        }

        const context = languageContextRef.current
        const session = languageServiceSessionRef.current
        if (
          !context ||
          !session ||
          !session.client.getState().openDocuments[context.document.uri]
        ) {
          return { suggestions: [] }
        }

        const localOffset = model.getOffsetAt(position)
        const sourceOffset = context.toSourceSelection({
          start: localOffset,
          end: localOffset
        }).start

        try {
          const response = await session.client.requestCompletion({
            document: context.document,
            offset: sourceOffset,
            context: createSourceEditorCompletionContextFromMonaco(completionContext)
          })
          return createMonacoCompletionList({
            response: localizeSourceLensCompletionResponse({ context, response }),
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
      }
    })

    return () => {
      disposable.dispose()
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
