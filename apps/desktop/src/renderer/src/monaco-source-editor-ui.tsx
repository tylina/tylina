import { useEffect, useRef } from 'react'
import type { JSX } from 'react'

import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from './editor-state'
import type { SourceEditorDocument } from './source-editor-model'

export interface MonacoSourceEditorProps {
  sourceDocument: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
  isActive: boolean
  onActivate: () => void
  onChange: (nextSource: string) => void
  onSelectSourceRange: (selection: SourceSelection) => void
}

declare global {
  interface Window {
    MonacoEnvironment?: {
      getWorker?(moduleId: string, label: string): Worker
    }
  }
}

let monacoConfigured = false

export function MonacoSourceEditor({
  sourceDocument,
  source,
  sourceSelection,
  isActive,
  onActivate,
  onChange,
  onSelectSourceRange
}: MonacoSourceEditorProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const applyingExternalChangeRef = useRef(false)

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

    const editor = monaco.editor.create(container, {
      automaticLayout: true,
      fontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
      fontSize: 13,
      lineNumbers: 'on',
      minimap: { enabled: false },
      model,
      overviewRulerLanes: 0,
      renderLineHighlight: 'line',
      scrollBeyondLastLine: false,
      tabSize: 2,
      wordWrap: 'off'
    })
    editorRef.current = editor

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
      applyingExternalChangeRef
    })

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
      editor.dispose()
      editorRef.current = null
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
      applyingExternalChangeRef
    })
  }, [isActive, sourceSelection?.start, sourceSelection?.end])

  return <div ref={containerRef} className="monacoSourceEditor" data-testid="monaco-source-editor" />
}

function configureMonaco(): void {
  if (!window.MonacoEnvironment) {
    window.MonacoEnvironment = {
      getWorker() {
        return new EditorWorker()
      }
    }
  }

  if (monacoConfigured) {
    return
  }

  if (!monaco.languages.getLanguages().some((language) => language.id === 'typst')) {
    monaco.languages.register({
      id: 'typst',
      extensions: ['.typ'],
      aliases: ['Typst', 'typst']
    })
  }

  monacoConfigured = true
}

function applyMonacoSourceSelection({
  editor,
  model,
  sourceSelection,
  isActive,
  applyingExternalChangeRef
}: {
  editor: monaco.editor.IStandaloneCodeEditor
  model: monaco.editor.ITextModel
  sourceSelection: SourceSelection | null
  isActive: boolean
  applyingExternalChangeRef: { current: boolean }
}): void {
  if (!sourceSelection) {
    return
  }

  const selection = createMonacoSelectionFromSourceSelection(model, sourceSelection)
  runMonacoExternalSync(applyingExternalChangeRef, () => {
    editor.setSelection(selection)
    editor.revealRangeInCenterIfOutsideViewport(selection)
    if (isActive) {
      editor.focus()
    }
  })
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
