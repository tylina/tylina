import { useEffect, useRef } from 'react'
import type { JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from '../../editor/state'
import {
  createMonacoDiagnosticMarkerData,
  type MonacoDiagnosticMarkerData
} from './diagnostics'
import { registerMonacoSourceEditorLanguageProviders } from './language-providers'
import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../language-service/session'
import {
  createSourceEditorNativeSelection,
  type SourceEditorCaretViewportRect,
  type SourceEditorDocument,
  type SourceEditorInsertionRequest
} from '../model'
import {
  configureMonaco,
  getTylinaMonacoTheme,
  TYLINA_MONACO_SCROLLBAR_SIZE_PX,
} from './typst-config'
import { registerSourceEditorHistoryCommands } from './history-commands'
import { MonacoCompositionGate } from './composition-gate'
import { isSameMonacoSourceEditorUri } from '../uri'

export interface MonacoSourceEditorProps {
  sourceDocument: SourceEditorDocument
  model: monaco.editor.ITextModel
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  isLanguageServiceDocumentSynced: boolean
  isActive: boolean
  insertionRequest: SourceEditorInsertionRequest | null
  onActivate: () => void
  onCompositionStart: () => void
  onCompositionEnd: () => void
  onUndo: () => unknown
  onRedo: () => unknown
  onSelectSourceRange: (selection: SourceSelection) => void
  onCaretViewportRectChange: (rect: SourceEditorCaretViewportRect | null) => void
  onInsertionApplied: (requestId: number) => void
}

export const SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER = 'tylina-source-editor-lsp'

export function MonacoSourceEditor({
  sourceDocument,
  model,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  isActive,
  insertionRequest,
  onActivate,
  onCompositionStart,
  onCompositionEnd,
  onUndo,
  onRedo,
  onSelectSourceRange,
  onCaretViewportRectChange,
  onInsertionApplied
}: MonacoSourceEditorProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const activeRangeDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  const applyingExternalChangeRef = useRef(false)
  const handledInsertionRequestRef = useRef<number | null>(null)
  const compositionGateRef = useRef(new MonacoCompositionGate())
  const compositionEndPendingRef = useRef(0)
  const focusedOwnerEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const sourceDocumentRef = useRef(sourceDocument)
  const diagnosticMarkersRef = useRef(diagnosticMarkers)
  const languageServiceSessionRef = useRef(languageServiceSession)
  const onCaretViewportRectChangeRef = useRef(onCaretViewportRectChange)
  const onUndoRef = useRef(onUndo)
  const onRedoRef = useRef(onRedo)
  sourceDocumentRef.current = sourceDocument
  diagnosticMarkersRef.current = diagnosticMarkers
  languageServiceSessionRef.current = languageServiceSession
  onCaretViewportRectChangeRef.current = onCaretViewportRectChange
  onUndoRef.current = onUndo
  onRedoRef.current = onRedo

  useEffect(() => {
    configureMonaco()

    const container = containerRef.current
    if (!container) {
      return
    }

    if (!isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)) {
      throw new Error(`Source editor model URI does not match document: ${sourceDocument.uri}`)
    }
    modelRef.current = model
    applyMonacoDiagnosticMarkers({
      model,
      sourceDocument,
      diagnosticMarkers
    })

    const overflowWidgetsDomNode = document.createElement('div')
    overflowWidgetsDomNode.className = 'monaco-editor tylinaMonacoOverflowWidgets'
    overflowWidgetsDomNode.dataset.sourceEditorOverflowWidgets = 'true'
    const syncOverflowWidgetsTheme = (): void => {
      const isDark = document.documentElement.dataset.theme === 'dark'
      overflowWidgetsDomNode.classList.toggle('vs', !isDark)
      overflowWidgetsDomNode.classList.toggle('vs-dark', isDark)
    }
    syncOverflowWidgetsTheme()
    window.addEventListener('tylina:color-theme-changed', syncOverflowWidgetsTheme)
    document.body.append(overflowWidgetsDomNode)

    let editor: monaco.editor.IStandaloneCodeEditor
    try {
      editor = monaco.editor.create(container, {
        'semanticHighlighting.enabled': true,
        automaticLayout: true,
        fixedOverflowWidgets: true,
        fontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
        fontSize: 13,
        inlayHints: { enabled: 'off' },
        lineNumbers: 'on',
        minimap: { enabled: false },
        model,
        overviewRulerLanes: 0,
        overflowWidgetsDomNode,
        quickSuggestions: {
          comments: false,
          other: true,
          strings: true
        },
        renderLineHighlight: 'line',
        scrollbar: {
          alwaysConsumeMouseWheel: false,
          horizontalScrollbarSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX,
          horizontalSliderSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX,
          useShadows: false,
          verticalScrollbarSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX,
          verticalSliderSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX
        },
        scrollBeyondLastLine: false,
        suggestOnTriggerCharacters: true,
        tabSize: 2,
        theme: getTylinaMonacoTheme(),
        wordBasedSuggestions: 'off',
        wordWrap: 'on'
      })
    } catch (error) {
      window.removeEventListener('tylina:color-theme-changed', syncOverflowWidgetsTheme)
      overflowWidgetsDomNode.remove()
      throw error
    }
    editorRef.current = editor
    const activeRangeDecorations = editor.createDecorationsCollection()
    activeRangeDecorationsRef.current = activeRangeDecorations

    const reportCaretViewportRect = (): void => {
      const selection = editor.getSelection()
      const position = selection?.getPosition()
      const visiblePosition = position ? editor.getScrolledVisiblePosition(position) : null
      if (!visiblePosition) {
        onCaretViewportRectChangeRef.current(null)
        return
      }
      const containerRect = container.getBoundingClientRect()
      const left = containerRect.left + visiblePosition.left
      const top = containerRect.top + visiblePosition.top
      onCaretViewportRectChangeRef.current({
        left,
        top,
        right: left + 2,
        bottom: top + visiblePosition.height
      })
    }

    const disposables = [
      ...registerSourceEditorHistoryCommands({
        editor,
        undo: () => onUndoRef.current(),
        redo: () => onRedoRef.current()
      }),
      editor.onDidFocusEditorText(onActivate),
      editor.onMouseDown(onActivate),
      editor.onDidCompositionStart(() => {
        compositionEndPendingRef.current = 0
        compositionGateRef.current.begin(model.getVersionId())
        onCompositionStart()
      }),
      editor.onDidCompositionEnd(() => {
        const completed = compositionGateRef.current.end()
        if (!completed) {
          return
        }
        compositionEndPendingRef.current = completed.id
        queueMicrotask(() => {
          if (
            compositionEndPendingRef.current !== completed.id ||
            editorRef.current !== editor ||
            modelRef.current !== model
          ) {
            return
          }
          compositionEndPendingRef.current = 0
          onCompositionEnd()
          onSelectSourceRange(
            createSourceSelectionFromMonacoSelection(model, editor.getSelection())
          )
        })
      }),
      editor.onDidChangeCursorSelection(() => {
        if (
          applyingExternalChangeRef.current ||
          compositionGateRef.current.isActive ||
          compositionEndPendingRef.current !== 0
        ) {
          return
        }

        onSelectSourceRange(createSourceSelectionFromMonacoSelection(model, editor.getSelection()))
        reportCaretViewportRect()
      }),
      editor.onDidScrollChange(reportCaretViewportRect),
      editor.onDidLayoutChange(reportCaretViewportRect)
    ]

    applyMonacoSourceSelection({
      editor,
      model,
      sourceSelection,
      isActive,
      activeRangeDecorations,
      applyingExternalChangeRef
    })
    reportCaretViewportRect()

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
      monaco.editor.setModelMarkers(model, SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER, [])
      activeRangeDecorations.clear()
      editor.dispose()
      window.removeEventListener('tylina:color-theme-changed', syncOverflowWidgetsTheme)
      overflowWidgetsDomNode.remove()
      compositionGateRef.current.cancel()
      compositionEndPendingRef.current = 0
      onCaretViewportRectChangeRef.current(null)
      editorRef.current = null
      if (activeRangeDecorationsRef.current === activeRangeDecorations) {
        activeRangeDecorationsRef.current = null
      }
      if (modelRef.current === model) {
        modelRef.current = null
      }
    }
  }, [model, sourceDocument.uri])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (
      !editor ||
      !model ||
      !insertionRequest ||
      insertionRequest.documentUri !== sourceDocument.uri ||
      handledInsertionRequestRef.current === insertionRequest.id
    ) {
      return
    }

    const start = model.getPositionAt(insertionRequest.selection.start)
    const end = model.getPositionAt(insertionRequest.selection.end)
    const selection = new monaco.Range(
      start.lineNumber,
      start.column,
      end.lineNumber,
      end.column
    )
    handledInsertionRequestRef.current = insertionRequest.id
    editor.pushUndoStop()
    editor.executeEdits('symbol-palette', [{
      range: selection,
      text: insertionRequest.text,
      forceMoveMarkers: true
    }])
    editor.pushUndoStop()
    if (isActive) {
      editor.focus()
    }
    onInsertionApplied(insertionRequest.id)
  }, [insertionRequest, isActive, onInsertionApplied, sourceDocument.uri])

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
    const selection = editor.getSelection()
    const position = selection?.getPosition()
    const visiblePosition = position ? editor.getScrolledVisiblePosition(position) : null
    const container = containerRef.current
    if (visiblePosition && container) {
      const containerRect = container.getBoundingClientRect()
      const left = containerRect.left + visiblePosition.left
      const top = containerRect.top + visiblePosition.top
      onCaretViewportRectChangeRef.current({
        left,
        top,
        right: left + 2,
        bottom: top + visiblePosition.height
      })
    }
  }, [isActive, sourceSelection?.start, sourceSelection?.end])

  useEffect(() => {
    const editor = editorRef.current
    if (!isActive) {
      focusedOwnerEditorRef.current = null
      return
    }
    if (!editor || focusedOwnerEditorRef.current === editor) {
      return
    }

    focusedOwnerEditorRef.current = editor
    editor.focus()
  }, [isActive, model, sourceDocument.uri])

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

export function applyMonacoSourceSelection({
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

export function createMonacoActiveSourceRangeDecorations({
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
          beforeContentClassName: 'tylinaInactiveSourceCaret',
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
