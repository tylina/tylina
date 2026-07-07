import { useEffect, useRef } from 'react'
import type { JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from './editor-state'
import {
  createMonacoDiagnosticMarkerData,
  type MonacoDiagnosticMarkerData
} from './monaco-source-editor-diagnostics'
import { registerMonacoSourceEditorLanguageProviders } from './monaco-source-editor-language-providers'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import {
  createSourceEditorNativeSelection,
  type SourceEditorDocument
} from './source-editor-model'
import {
  configureMonaco,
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
      inlayHints: { enabled: 'off' },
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

    const disposables = registerMonacoSourceEditorLanguageProviders({
      languageId: sourceDocument.languageId,
      sourceDocumentRef,
      languageServiceSessionRef,
      diagnosticMarkersRef
    })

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
