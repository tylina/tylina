import { useEditorHost } from '../../app/editor-host'
import { useEditorTypographyPreferences } from '../../app/typography'
import { useEffect, useRef } from 'react'
import type { JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from '../../editor/state'
import {
  applyMonacoSourceDiagnosticMarkers,
  retainMonacoSourceDiagnosticMarkers
} from './diagnostic-marker-registry'
import {
  bindSourceEditorLanguageProviders,
  type SourceEditorLanguageProviderHandle
} from './language-provider-registry'
import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../language-service/session'
import {
  createSourceEditorInsertionRequestKey,
  createSourceEditorNativeSelection,
  type SourceEditorCaretViewportRect,
  type SourceEditorDocument,
  type SourceEditorInsertionRequest
} from '../model'
import {
  configureMonaco,
  getTylinaMonacoTheme,
  TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
  TYLINA_MONACO_SCROLLBAR_SIZE_PX,
} from './typst-config'
import { registerSourceEditorHistoryCommands } from './history-commands'
import { MonacoCompositionGate } from './composition-gate'
import { isSameMonacoSourceEditorUri } from '../uri'
import {
  bindMonacoOverflowWidgetCommands,
  createMonacoOverflowWidgetsHost
} from './overflow-widgets'
import { registerMonacoCommandTarget } from './active-editor-command'
import { registerTypstEditingCommands } from './typst-editing-commands'
import { shouldReportMonacoSourceSelection } from './selection-ownership'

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
  onInsertionApplied: (request: SourceEditorInsertionRequest) => void
}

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
  const host = useEditorHost()
  const { preferences: typography } = useEditorTypographyPreferences(host?.editorSettings)
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const activeRangeDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  const applyingExternalChangeRef = useRef(false)
  const isActiveRef = useRef(isActive)
  const handledInsertionRequestRef = useRef<string | null>(null)
  const compositionGateRef = useRef(new MonacoCompositionGate())
  const compositionEndPendingRef = useRef(0)
  const focusedOwnerEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const languageProviderHandleRef = useRef<SourceEditorLanguageProviderHandle | null>(null)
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
  isActiveRef.current = isActive

  useEffect(() => {
    configureMonaco()

    const container = containerRef.current
    // A workspace can retire this render's model before passive effects run.
    // The replacement model reruns this effect; never attach the retired model.
    if (!container || model.isDisposed()) {
      return
    }

    if (!isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)) {
      throw new Error(`Source editor model URI does not match document: ${sourceDocument.uri}`)
    }
    modelRef.current = model
    applyMonacoSourceDiagnosticMarkers({
      model,
      sourceDocument,
      diagnosticMarkers
    })
    const diagnosticMarkersRetainer = retainMonacoSourceDiagnosticMarkers(model)

    const overflowWidgetsHost = createMonacoOverflowWidgetsHost({
      parent: document.body,
      owner: 'source-editor'
    })

    let editor: monaco.editor.IStandaloneCodeEditor
    try {
      editor = monaco.editor.create(container, {
        'semanticHighlighting.enabled': true,
        ...TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
        automaticLayout: true,
        fixedOverflowWidgets: true,
        fontFamily: typography.sourceFontFamily,
        fontSize: typography.sourceFontSize,
        inlayHints: { enabled: 'off' },
        lineNumbers: 'on',
        minimap: { enabled: false },
        model,
        overviewRulerLanes: 0,
        overflowWidgetsDomNode: overflowWidgetsHost.domNode,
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
      overflowWidgetsHost.dispose()
      throw error
    }
    editorRef.current = editor
    const overflowWidgetCommands = bindMonacoOverflowWidgetCommands({
      editor,
      domNode: overflowWidgetsHost.domNode
    })
    const commandTarget = registerMonacoCommandTarget(editor, {
      hasPendingComposition: () => compositionGateRef.current.isActive || compositionEndPendingRef.current !== 0,
      surface: 'source',
      getFilePath: () => sourceDocumentRef.current.filePath
    })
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
      ...(sourceDocument.languageId === 'typst'
        ? registerTypstEditingCommands({
            editor,
            model,
            prepareSourceCommand:
              host?.documentIntelligence?.prepareSourceCommand
          })
        : []),
      ...registerSourceEditorHistoryCommands({
        editor,
        undo: () => onUndoRef.current(),
        redo: () => onRedoRef.current()
      }),
      editor.onDidFocusEditorText(() => {
        languageProviderHandleRef.current?.activate()
        commandTarget.activate()
        onActivate()
      }),
      editor.onMouseDown(() => {
        languageProviderHandleRef.current?.activate()
        commandTarget.activate()
        onActivate()
      }),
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
          compositionEndPendingRef.current !== 0 ||
          !shouldReportMonacoSourceSelection({
            isActive: isActiveRef.current,
            hasTextFocus: editor.hasTextFocus()
          })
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
      diagnosticMarkersRetainer.dispose()
      activeRangeDecorations.clear()
      overflowWidgetCommands.dispose()
      commandTarget.dispose()
      editor.dispose()
      overflowWidgetsHost.dispose()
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
    editorRef.current?.updateOptions({
      fontFamily: typography.sourceFontFamily,
      fontSize: typography.sourceFontSize
    })
  }, [typography.sourceFontFamily, typography.sourceFontSize])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    const insertionRequestKey = insertionRequest
      ? createSourceEditorInsertionRequestKey(insertionRequest)
      : null
    if (
      !editor ||
      !model ||
      !insertionRequest ||
      insertionRequest.documentUri !== sourceDocument.uri ||
      handledInsertionRequestRef.current === insertionRequestKey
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
    handledInsertionRequestRef.current = insertionRequestKey
    editor.pushUndoStop()
    editor.executeEdits(insertionRequest.owner, [{
      range: selection,
      text: insertionRequest.text,
      forceMoveMarkers: true
    }])
    const selectionOffset = insertionRequest.selectionOffset ?? insertionRequest.text.length
    if (
      Number.isInteger(selectionOffset) &&
      selectionOffset >= 0 &&
      selectionOffset <= insertionRequest.text.length
    ) {
      const caret = model.getPositionAt(insertionRequest.selection.start + selectionOffset)
      editor.setPosition(caret)
    }
    editor.pushUndoStop()
    if (isActive) {
      editor.focus()
    }
    onInsertionApplied(insertionRequest)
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

    applyMonacoSourceDiagnosticMarkers({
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

    const handle = bindSourceEditorLanguageProviders({
      languageId: sourceDocument.languageId,
      binding: {
        sourceDocumentRef,
        languageServiceSessionRef,
        diagnosticMarkersRef
      }
    })
    languageProviderHandleRef.current = handle
    if (isActive && editorRef.current?.hasTextFocus()) handle.activate()

    return () => {
      handle.dispose()
      if (languageProviderHandleRef.current === handle) {
        languageProviderHandleRef.current = null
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
