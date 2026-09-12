import { useEditorHost } from '../../app/editor-host'
import {
  scaleSourceEditorLineHeight,
  useEditorTypographyPreferences
} from '../../app/typography'
import { useContext, useEffect, useRef } from 'react'
import { SourceLensInputHandoffContext } from '../input-handoff-context'
import { acceptSourceHandoffInput } from './input-handoff'
import type { CSSProperties, JSX } from 'react'

import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  configureMonaco,
  getTylinaMonacoTheme,
  TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
  TYLINA_MONACO_SCROLLBAR_SIZE_PX,
  TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID,
} from '../../source-editor/monaco/typst-config'
import type { DocumentArrowDirection } from '../../editor/state'
import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import type { SourceLensLanguageContext } from '../language-context'
import { bindSourceLensMonacoLanguageProviders } from './language-provider-registry'
import { MonacoCompositionGate } from '../../source-editor/monaco/composition-gate'
import {
  bindMonacoOverflowWidgetCommands,
  createMonacoOverflowWidgetsHost
} from '../../source-editor/monaco/overflow-widgets'
import {
  createSourceLensBackspaceKeyIntent,
  createSourceLensEnterKeyIntent,
  shouldApplySourceLensExternalValue,
  shouldPublishSourceLensLocalValue,
  shouldRequestSourceLensBoundaryFinishAfterArrow,
  type SourceLensBoundaryArrowKey,
  type SourceLensTextSelection
} from '../model'
import type { SourceLensHistoryRequest } from '../model'
import {
  createSourceLensEditorViewportHeight,
  SOURCE_LENS_EDITOR_LINE_HEIGHT_PX,
  SOURCE_LENS_EDITOR_VERTICAL_PADDING_PX
} from '../layout'
import { registerMonacoCommandTarget } from '../../source-editor/monaco/active-editor-command'
import { registerTypstEditingCommands } from '../../source-editor/monaco/typst-editing-commands'
import { seedSourceLensInitialHistory } from './initial-history'
import { applyLocalizedSourceDiagnosticMarkers } from './diagnostics'

export interface SourceLensMonacoEditorProps {
  value: string
  historyRequest: SourceLensHistoryRequest | null
  rowCount: number
  heightPx?: number
  initialSelection?: SourceLensTextSelection
  initialHistoryValue?: string
  initialHistorySelection?: SourceLensTextSelection
  shouldFocus: boolean
  autoTriggerSuggest: boolean
  languageContext: SourceLensLanguageContext | null
  isLanguageServiceDocumentSynced: boolean
  languageServiceSession: SourceEditorLanguageServiceSession | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  onRequestFinish: (direction?: DocumentArrowDirection) => void
}

let sourceLensMonacoModelId = 0

export function SourceLensMonacoEditor({
  value,
  historyRequest,
  rowCount,
  heightPx,
  initialSelection,
  initialHistoryValue,
  initialHistorySelection,
  shouldFocus,
  autoTriggerSuggest,
  languageContext,
  isLanguageServiceDocumentSynced,
  languageServiceSession,
  diagnosticMarkers,
  onChange,
  onCommit,
  onCancel,
  onRequestFinish
}: SourceLensMonacoEditorProps): JSX.Element {
  const host = useEditorHost()
  const { preferences: typography } = useEditorTypographyPreferences(host?.editorSettings)
  const handoffContext = useContext(SourceLensInputHandoffContext)
  const handoff = handoffContext?.handoff
  const inputPending = Boolean(handoffContext?.commandsPending || handoffContext?.compositionActive)
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const initiallySelectedModelRef = useRef<monaco.editor.ITextModel | null>(null)
  const applyingExternalChangeRef = useRef(false)
  const autoTriggerSuggestTimeoutRef = useRef<number | null>(null)
  const boundaryArrowFrameRef = useRef<number | null>(null)
  const hasAutoTriggeredSuggestRef = useRef(false)
  const languageContextRef = useRef<SourceLensLanguageContext | null>(languageContext)
  const diagnosticMarkersRef = useRef(diagnosticMarkers)
  const languageServiceSessionRef =
    useRef<SourceEditorLanguageServiceSession | null>(languageServiceSession)
  const lastLocalValueRef = useRef<string | null>(null)
  const lastPublishedValueRef = useRef<string | null>(value)
  const onChangeRef = useRef(onChange)
  const onCommitRef = useRef(onCommit)
  const onCancelRef = useRef(onCancel)
  const onRequestFinishRef = useRef(onRequestFinish)
  const modelUriRef = useRef<string | null>(null)
  const compositionGateRef = useRef(new MonacoCompositionGate())
  const compositionPublishPendingRef = useRef(0)

  languageContextRef.current = languageContext
  diagnosticMarkersRef.current = diagnosticMarkers
  languageServiceSessionRef.current = languageServiceSession
  onChangeRef.current = onChange
  onCommitRef.current = onCommit
  onCancelRef.current = onCancel
  onRequestFinishRef.current = onRequestFinish
  const isMonacoSuggestWidgetVisible = (): boolean =>
    Boolean(
      containerRef.current?.querySelector('.suggest-widget.visible') ||
        document.querySelector('.suggest-widget.visible')
    )
  const hideSourceLensMonacoOverlayWidgets = (): void => {
    const editor = editorRef.current
    if (!editor) {
      return
    }

    editor.trigger('tylina-source-lens', 'hideSuggestWidget', {})
    editor.trigger('tylina-source-lens', 'editor.action.hideHover', {})
  }
  const scheduleBoundaryFinishAfterArrow = ({
    editor,
    model,
    key,
    beforeSelection,
    altKey,
    ctrlKey,
    metaKey,
    shiftKey,
    suggestWidgetVisible
  }: {
    editor: monaco.editor.IStandaloneCodeEditor
    model: monaco.editor.ITextModel
    key: SourceLensBoundaryArrowKey
    beforeSelection: SourceLensTextSelection
    altKey: boolean
    ctrlKey: boolean
    metaKey: boolean
    shiftKey: boolean
    suggestWidgetVisible: boolean
  }): void => {
    if (boundaryArrowFrameRef.current !== null) {
      window.cancelAnimationFrame(boundaryArrowFrameRef.current)
    }

    boundaryArrowFrameRef.current = window.requestAnimationFrame(() => {
      boundaryArrowFrameRef.current = null
      if (editorRef.current !== editor || modelRef.current !== model) {
        return
      }

      const afterSelection = createSourceLensSelectionFromMonacoSelection(
        model,
        editor.getSelection()
      )
      if (
        shouldRequestSourceLensBoundaryFinishAfterArrow({
          value: model.getValue(),
          beforeSelection,
          afterSelection,
          key,
          altKey,
          ctrlKey,
          metaKey,
          shiftKey,
          suggestWidgetVisible: suggestWidgetVisible || isMonacoSuggestWidgetVisible()
        })
      ) {
        hideSourceLensMonacoOverlayWidgets()
        onRequestFinishRef.current(createSourceLensBoundaryFinishDirection(key))
      }
    })
  }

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
      initialHistoryValue ?? value,
      TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID,
      monaco.Uri.parse(modelUriRef.current)
    )
    modelRef.current = model
    const sourceLens = container.closest<HTMLElement>('.sourceLens')
    const overflowWidgetsHost = createMonacoOverflowWidgetsHost({
      parent: sourceLens ?? document.body,
      owner: 'source-lens'
    })
    let editor: monaco.editor.IStandaloneCodeEditor
    try {
      editor = monaco.editor.create(container, {
        'semanticHighlighting.enabled': true,
        ...TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
        automaticLayout: true,
        contextmenu: false,
        editContext: false,
        fixedOverflowWidgets: true,
        folding: false,
        fontFamily: typography.sourceFontFamily,
        fontSize: typography.sourceFontSize,
        glyphMargin: false,
        inlayHints: { enabled: 'off' },
        lineDecorationsWidth: 0,
        lineHeight: scaleSourceEditorLineHeight(
          SOURCE_LENS_EDITOR_LINE_HEIGHT_PX,
          typography.sourceFontSize
        ),
        lineNumbers: 'off',
        lineNumbersMinChars: 0,
        minimap: { enabled: false },
        model,
        occurrencesHighlight: 'off',
        overviewRulerLanes: 0,
        overflowWidgetsDomNode: overflowWidgetsHost.domNode,
        padding: {
          top: SOURCE_LENS_EDITOR_VERTICAL_PADDING_PX,
          bottom: SOURCE_LENS_EDITOR_VERTICAL_PADDING_PX
        },
        quickSuggestions: {
          comments: false,
          other: true,
          strings: true
        },
        renderLineHighlight: 'none',
        scrollbar: {
          alwaysConsumeMouseWheel: false,
          horizontalScrollbarSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX,
          horizontalSliderSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX,
          useShadows: false,
          verticalScrollbarSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX,
          verticalSliderSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX
        },
        scrollBeyondLastLine: false,
        selectionHighlight: false,
        suggestOnTriggerCharacters: true,
        tabSize: 2,
        theme: getTylinaMonacoTheme(),
        wordBasedSuggestions: 'off',
        wordWrap: 'on'
      })
    } catch (error) {
      overflowWidgetsHost.dispose()
      model.dispose()
      modelRef.current = null
      throw error
    }
    editorRef.current = editor
    seedSourceLensInitialHistory({
      model,
      initialValue: initialHistoryValue,
      initialSelection: initialHistorySelection,
      value,
      selection: initialSelection
    })
    const overflowWidgetCommands = bindMonacoOverflowWidgetCommands({
      editor,
      domNode: overflowWidgetsHost.domNode
    })
    const commandTarget = registerMonacoCommandTarget(editor, { surface: 'lens' })
    commandTarget.activate()

    const disposables = [
      ...registerTypstEditingCommands({
        editor,
        model,
        prepareSourceCommand: host?.documentIntelligence?.prepareSourceCommand,
        continueListOnEnter: false,
        continueListOnShiftEnter: true
      }),
      editor.onDidChangeModelContent(() => {
        const nextValue = model.getValue()
        if (shouldPublishSourceLensLocalValue({
          applyingExternalChange: applyingExternalChangeRef.current,
          modelValue: nextValue,
          lastPublishedValue: lastPublishedValueRef.current
        })) {
          lastLocalValueRef.current = nextValue
          lastPublishedValueRef.current = nextValue
          onChangeRef.current(nextValue)
        }
      }),
      editor.onDidCompositionStart(() => {
        compositionPublishPendingRef.current = 0
        compositionGateRef.current.begin(model.getVersionId())
      }),
      editor.onDidCompositionEnd(() => {
        const completed = compositionGateRef.current.end()
        if (!completed || applyingExternalChangeRef.current) {
          return
        }
        compositionPublishPendingRef.current = completed.id
        queueMicrotask(() => {
          if (
            compositionPublishPendingRef.current !== completed.id ||
            modelRef.current !== model ||
            editorRef.current !== editor
          ) {
            return
          }
          compositionPublishPendingRef.current = 0
          const nextValue = model.getValue()
          if (shouldPublishSourceLensLocalValue({
            applyingExternalChange: applyingExternalChangeRef.current,
            modelValue: nextValue,
            lastPublishedValue: lastPublishedValueRef.current
          })) {
            lastLocalValueRef.current = nextValue
            lastPublishedValueRef.current = nextValue
            onChangeRef.current(nextValue)
          }
        })
      }),
      editor.onKeyDown((event) => {
        const browserEvent = event.browserEvent
        const key = browserEvent.key
        if (browserEvent.isComposing || compositionGateRef.current.isActive) {
          return
        }
        if (key === 'Escape') {
          event.preventDefault()
          hideSourceLensMonacoOverlayWidgets()
          onCancelRef.current()
          return
        }

        const backspaceIntent = createSourceLensBackspaceKeyIntent({
          key,
          value: model.getValue(),
          selection: createSourceLensSelectionFromMonacoSelection(
            model,
            editor.getSelection()
          )
        })
        if (backspaceIntent === 'finish-left') {
          event.preventDefault()
          browserEvent.stopPropagation()
          hideSourceLensMonacoOverlayWidgets()
          onRequestFinishRef.current('left')
          return
        }

        if (isSourceLensBoundaryArrowKey(key)) {
          scheduleBoundaryFinishAfterArrow({
            editor,
            model,
            key,
            beforeSelection: createSourceLensSelectionFromMonacoSelection(
              model,
              editor.getSelection()
            ),
            altKey: browserEvent.altKey,
            ctrlKey: browserEvent.ctrlKey,
            metaKey: browserEvent.metaKey,
            shiftKey: browserEvent.shiftKey,
            suggestWidgetVisible: isMonacoSuggestWidgetVisible()
          })
          return
        }

        if (key !== 'Enter') {
          return
        }

        const sourceLensEnterIntent = createSourceLensEnterKeyIntent({
          key,
          altKey: browserEvent.altKey,
          ctrlKey: browserEvent.ctrlKey,
          metaKey: browserEvent.metaKey,
          shiftKey: browserEvent.shiftKey,
          suggestWidgetVisible: isMonacoSuggestWidgetVisible()
        })
        if (!sourceLensEnterIntent) {
          return
        }

        event.preventDefault()
        browserEvent.stopPropagation()

        if (sourceLensEnterIntent === 'insert-newline') {
          editor.trigger('source-lens', 'lineBreakInsert', {})
          return
        }

        if (sourceLensEnterIntent === 'insert-line-after') {
          editor.trigger('source-lens', 'editor.action.insertLineAfter', {})
          return
        }

        if (sourceLensEnterIntent === 'insert-line-before') {
          editor.trigger('source-lens', 'editor.action.insertLineBefore', {})
          return
        }

        if (sourceLensEnterIntent === 'commit') {
          hideSourceLensMonacoOverlayWidgets()
          onCommitRef.current()
          return
        }
      })
    ]

    return () => {
      for (const disposable of disposables) {
        disposable.dispose()
      }
      monaco.editor.setModelMarkers(model, SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER, [])
      if (autoTriggerSuggestTimeoutRef.current !== null) {
        window.clearTimeout(autoTriggerSuggestTimeoutRef.current)
        autoTriggerSuggestTimeoutRef.current = null
      }
      if (boundaryArrowFrameRef.current !== null) {
        window.cancelAnimationFrame(boundaryArrowFrameRef.current)
        boundaryArrowFrameRef.current = null
      }
      hideSourceLensMonacoOverlayWidgets()
      overflowWidgetCommands.dispose()
      commandTarget.dispose()
      editor.dispose()
      overflowWidgetsHost.dispose()
      model.dispose()
      compositionGateRef.current.cancel()
      compositionPublishPendingRef.current = 0
      editorRef.current = null
      modelRef.current = null
    }
  }, [])

  useEffect(() => {
    editorRef.current?.updateOptions({
      fontFamily: typography.sourceFontFamily,
      fontSize: typography.sourceFontSize,
      lineHeight: scaleSourceEditorLineHeight(
        SOURCE_LENS_EDITOR_LINE_HEIGHT_PX,
        typography.sourceFontSize
      )
    })
  }, [typography.sourceFontFamily, typography.sourceFontSize])

  useEffect(() => {
    const editor = editorRef.current
    if (
      !editor ||
      !historyRequest ||
      compositionGateRef.current.isActive ||
      compositionPublishPendingRef.current !== 0
    ) {
      return
    }
    editor.trigger('application-menu', historyRequest.direction, null)
  }, [historyRequest?.id])

  useEffect(() => {
    const model = modelRef.current
    if (!model) {
      return
    }

    const modelValue = model.getValue()
    if (
      !shouldApplySourceLensExternalValue({
        modelValue,
        externalValue: value,
        lastLocalValue: lastLocalValueRef.current
      })
    ) {
      if (modelValue === value && lastLocalValueRef.current === value) {
        lastLocalValueRef.current = null
      }
      return
    }

    applyingExternalChangeRef.current = true
    try {
      model.setValue(value)
      lastPublishedValueRef.current = value
      lastLocalValueRef.current = null
    } finally {
      applyingExternalChangeRef.current = false
    }
  }, [value])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (!editor || !model || !shouldFocus || inputPending) {
      return
    }

    editor.focus()
    if (initiallySelectedModelRef.current !== model) {
      initiallySelectedModelRef.current = model
      editor.setSelection(createMonacoSelectionFromSourceLensSelection(model,
        initialSelection ?? { start: 0, end: model.getValueLength() }))
    }

    if (languageContext) return handoff?.attach(languageContext.sessionId,
      (input) => acceptSourceHandoffInput(editor, input))
  }, [initialSelection?.end, initialSelection?.start, shouldFocus, inputPending, handoff, languageContext?.sessionId])

  useEffect(() => {
    const editor = editorRef.current
    if (
      !autoTriggerSuggest ||
      !isLanguageServiceDocumentSynced ||
      !shouldFocus ||
      !editor ||
      hasAutoTriggeredSuggestRef.current
    ) {
      return
    }

    hasAutoTriggeredSuggestRef.current = true
    autoTriggerSuggestTimeoutRef.current = window.setTimeout(() => {
      autoTriggerSuggestTimeoutRef.current = null
      if (editorRef.current === editor) {
        editor.trigger('tylina-source-lens', 'editor.action.triggerSuggest', {})
      }
    }, 0)

    return () => {
      if (autoTriggerSuggestTimeoutRef.current !== null) {
        window.clearTimeout(autoTriggerSuggestTimeoutRef.current)
        autoTriggerSuggestTimeoutRef.current = null
      }
    }
  }, [autoTriggerSuggest, isLanguageServiceDocumentSynced, shouldFocus])

  useEffect(() => {
    const model = modelRef.current
    if (!model) {
      return
    }

    applyLocalizedSourceDiagnosticMarkers({
      model,
      context: languageContext,
      markers: diagnosticMarkers,
      owner: SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER
    })
  }, [diagnosticMarkers, languageContext])

  useEffect(() => {
    configureMonaco()

    const binding = bindSourceLensMonacoLanguageProviders({
      languageId: TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID,
      binding: {
        modelRef,
        languageContextRef,
        languageServiceSessionRef,
        diagnosticMarkersRef
      }
    })

    return () => binding.dispose()
  }, [])

  return (
    <div
      className="sourceLensMonacoEditor"
      data-testid="source-lens-monaco-editor"
      data-source-lens-rows={rowCount}
      ref={containerRef}
      style={{
        '--source-lens-rows': String(rowCount),
        height: heightPx === undefined
          ? `min(var(--source-lens-max-height, 360px), ${createSourceLensEditorViewportHeight(rowCount)}px)`
          : `min(var(--source-lens-max-height, 360px), ${heightPx}px)`
      } as CSSProperties}
    />
  )
}

const SOURCE_LENS_DIAGNOSTIC_MARKER_OWNER = 'tylina-source-lens-lsp'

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

function isSourceLensBoundaryArrowKey(key: string): key is SourceLensBoundaryArrowKey {
  return (
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'ArrowUp' ||
    key === 'ArrowDown'
  )
}

function clampTextOffset(offset: number, length: number): number {
  if (!Number.isFinite(offset)) {
    return 0
  }
  return Math.max(0, Math.min(Math.trunc(offset), length))
}
