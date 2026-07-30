import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX } from 'react'

import type { SourceRange } from '@tylina/document-intelligence'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from '../../editor/state'
import { setMonacoHiddenAreas } from '../../editor/source-repository/monaco-private'
import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import type { SourceEditorDocument } from '../../source-editor/model'
import { isSameMonacoSourceEditorUri } from '../../source-editor/uri'
import { MonacoCompositionGate } from '../../source-editor/monaco/composition-gate'
import {
  applyMonacoSourceDiagnosticMarkers,
  retainMonacoSourceDiagnosticMarkers
} from '../../source-editor/monaco/diagnostic-marker-registry'
import { registerSourceEditorHistoryCommands } from '../../source-editor/monaco/history-commands'
import { registerMonacoCommandTarget } from '../../source-editor/monaco/active-editor-command'
import { registerTypstEditingCommands } from '../../source-editor/monaco/typst-editing-commands'
import {
  bindSourceEditorLanguageProviders,
  type SourceEditorLanguageProviderHandle
} from '../../source-editor/monaco/language-provider-registry'
import {
  bindMonacoOverflowWidgetCommands,
  createMonacoOverflowWidgetsHost
} from '../../source-editor/monaco/overflow-widgets'
import {
  configureMonaco,
  getTylinaMonacoTheme,
  TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
  TYLINA_MONACO_SCROLLBAR_SIZE_PX
} from '../../source-editor/monaco/typst-config'
import { clearDocumentPrefixAreaDecorations } from './monaco-lifecycle'
import {
  documentPrefixViewportEndOffset,
  shouldRequestDocumentPrefixExitAfterDown
} from './model'

const PREFIX_LINE_HEIGHT_PX = 20
const PREFIX_VERTICAL_PADDING_PX = 8
const PREFIX_MIN_HEIGHT_PX = PREFIX_LINE_HEIGHT_PX + PREFIX_VERTICAL_PADDING_PX * 2

export function DocumentPrefixArea({
  model,
  sourceDocument,
  range,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  active,
  focusRequest,
  onActivate,
  onTrackedEnd,
  onCompositionStart,
  onCompositionEnd,
  onUndo,
  onRedo,
  onExitToDocument
}: {
  model: monaco.editor.ITextModel
  sourceDocument: SourceEditorDocument
  range: SourceRange
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  active: boolean
  focusRequest: number
  onActivate(source: string, selection: SourceSelection): void
  onTrackedEnd(source: string, endOffset: number): void
  onCompositionStart(): void
  onCompositionEnd(): void
  onUndo(): unknown
  onRedo(): unknown
  onExitToDocument(
    direction: 'right' | 'down',
    source: string,
    prefixEndOffset: number
  ): void
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const applyProjectionRef = useRef<(() => void) | null>(null)
  const revealPrefixCaretRef = useRef<(() => void) | null>(null)
  const trackedRangeDecorationRef = useRef<string | null>(null)
  const hiddenSuffixDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  const languageProviderHandleRef = useRef<SourceEditorLanguageProviderHandle | null>(null)
  const compositionGateRef = useRef(new MonacoCompositionGate())
  const compositionEndPendingRef = useRef(0)
  const applyingSelectionRef = useRef(false)
  const sourceDocumentRef = useRef(sourceDocument)
  const diagnosticMarkersRef = useRef(diagnosticMarkers)
  const languageServiceSessionRef = useRef(languageServiceSession)
  const onActivateRef = useRef(onActivate)
  const onTrackedEndRef = useRef(onTrackedEnd)
  const onCompositionStartRef = useRef(onCompositionStart)
  const onCompositionEndRef = useRef(onCompositionEnd)
  const onUndoRef = useRef(onUndo)
  const onRedoRef = useRef(onRedo)
  const onExitToDocumentRef = useRef(onExitToDocument)
  const [height, setHeight] = useState(PREFIX_MIN_HEIGHT_PX)
  sourceDocumentRef.current = sourceDocument
  diagnosticMarkersRef.current = diagnosticMarkers
  languageServiceSessionRef.current = languageServiceSession
  onActivateRef.current = onActivate
  onTrackedEndRef.current = onTrackedEnd
  onCompositionStartRef.current = onCompositionStart
  onCompositionEndRef.current = onCompositionEnd
  onUndoRef.current = onUndo
  onRedoRef.current = onRedo
  onExitToDocumentRef.current = onExitToDocument

  useEffect(() => {
    configureMonaco()
    const container = containerRef.current
    if (!container) return
    if (!isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)) {
      throw new Error(`Document Prefix model URI does not match: ${sourceDocument.uri}`)
    }

    trackedRangeDecorationRef.current = model.deltaDecorations(
      [],
      [createTrackedPrefixDecoration(model, range.end.offset)]
    )[0]
    applyMonacoSourceDiagnosticMarkers({ model, sourceDocument, diagnosticMarkers })
    const markerRetainer = retainMonacoSourceDiagnosticMarkers(model)
    const overflowWidgetsHost = createMonacoOverflowWidgetsHost({
      parent: document.body,
      owner: 'document-prefix'
    })

    let editor: monaco.editor.IStandaloneCodeEditor
    try {
      editor = monaco.editor.create(container, {
        'semanticHighlighting.enabled': true,
        ...TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
        automaticLayout: true,
        contextmenu: true,
        fixedOverflowWidgets: true,
        folding: false,
        fontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
        fontSize: 13,
        glyphMargin: false,
        inlayHints: { enabled: 'off' },
        lineDecorationsWidth: 10,
        lineHeight: PREFIX_LINE_HEIGHT_PX,
        lineNumbers: 'on',
        lineNumbersMinChars: 5,
        minimap: { enabled: false },
        model,
        occurrencesHighlight: 'off',
        overviewRulerLanes: 0,
        overflowWidgetsDomNode: overflowWidgetsHost.domNode,
        padding: { top: PREFIX_VERTICAL_PADDING_PX, bottom: PREFIX_VERTICAL_PADDING_PX },
        quickSuggestions: { comments: false, other: true, strings: true },
        renderLineHighlight: 'none',
        scrollbar: {
          alwaysConsumeMouseWheel: false,
          horizontal: 'hidden',
          handleMouseWheel: true,
          useShadows: false,
          vertical: 'auto',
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
      markerRetainer.dispose()
      overflowWidgetsHost.dispose()
      throw error
    }
    editorRef.current = editor
    hiddenSuffixDecorationsRef.current = editor.createDecorationsCollection()
    const overflowWidgetCommands = bindMonacoOverflowWidgetCommands({
      editor,
      domNode: overflowWidgetsHost.domNode
    })
    const commandTarget = registerMonacoCommandTarget(editor, {
      surface: 'prefix',
      getFilePath: () => sourceDocumentRef.current.filePath
    })
    let revealCaretFrame = 0
    let heightFrame = 0
    let boundaryDownFrame = 0

    const readTrackedEnd = (): number => {
      const id = trackedRangeDecorationRef.current
      const decoration = id ? model.getDecorationRange(id) : null
      return decoration
        ? model.getOffsetAt(decoration.getEndPosition())
        : Math.min(range.end.offset, model.getValueLength())
    }
    const updateHeight = (): void => {
      window.cancelAnimationFrame(heightFrame)
      heightFrame = window.requestAnimationFrame(() => {
        if (editorRef.current !== editor) return
        setHeight(Math.max(PREFIX_MIN_HEIGHT_PX, Math.ceil(editor.getContentHeight())))
      })
    }
    const readViewportEnd = (): number =>
      documentPrefixViewportEndOffset(model.getValue(), readTrackedEnd())
    const isSuggestWidgetVisible = (): boolean => Boolean(
      container.querySelector('.suggest-widget.visible') ||
      overflowWidgetsHost.domNode.querySelector('.suggest-widget.visible')
    )
    const revealPrefixCaret = (): void => {
      window.cancelAnimationFrame(revealCaretFrame)
      revealCaretFrame = window.requestAnimationFrame(() => {
        if (editorRef.current !== editor) return
        const position = editor.getPosition()
        const documentSurface = container.closest<HTMLElement>('.documentSurface')
        if (!position || !documentSurface) return
        if (documentSurface.dataset.slidesMode === 'true') {
          editor.revealPositionInCenterIfOutsideViewport(position)
          return
        }
        const visiblePosition = position
          ? editor.getScrolledVisiblePosition(position)
          : null
        if (!visiblePosition) return

        const containerRect = container.getBoundingClientRect()
        const surfaceRect = documentSurface.getBoundingClientRect()
        const margin = 16
        const caretTop = containerRect.top + visiblePosition.top
        const caretBottom = caretTop + visiblePosition.height
        const visibleTop = surfaceRect.top + margin
        const visibleBottom = surfaceRect.bottom - margin
        const scrollDelta = caretTop < visibleTop
          ? caretTop - visibleTop
          : caretBottom > visibleBottom
            ? caretBottom - visibleBottom
            : 0
        if (scrollDelta !== 0) {
          documentSurface.scrollTo({
            top: Math.max(0, documentSurface.scrollTop + scrollDelta),
            behavior: 'auto'
          })
        }
      })
    }
    revealPrefixCaretRef.current = revealPrefixCaret
    const applyProjection = (): void => {
      const endOffset = readViewportEnd()
      const end = model.getPositionAt(endOffset)
      const lineCount = model.getLineCount()
      setMonacoHiddenAreas(
        editor,
        end.lineNumber < lineCount
          ? [new monaco.Range(
              end.lineNumber + 1,
              1,
              lineCount,
              model.getLineMaxColumn(lineCount)
            )]
          : []
      )
      const maxColumn = model.getLineMaxColumn(end.lineNumber)
      hiddenSuffixDecorationsRef.current?.set(
        end.column < maxColumn
          ? [{
              range: new monaco.Range(
                end.lineNumber,
                end.column,
                end.lineNumber,
                maxColumn
              ),
              options: { inlineClassName: 'documentPrefixHiddenSuffix' }
            }]
          : []
      )
      updateHeight()
    }
    applyProjectionRef.current = applyProjection
    const clampSelection = (): SourceSelection => {
      const endOffset = readViewportEnd()
      const selection = editor.getSelection()
      const anchor = selection
        ? model.getOffsetAt({
            lineNumber: selection.selectionStartLineNumber,
            column: selection.selectionStartColumn
          })
        : endOffset
      const head = selection ? model.getOffsetAt(selection.getPosition()) : endOffset
      const clampedAnchor = Math.max(0, Math.min(endOffset, anchor))
      const clampedHead = Math.max(0, Math.min(endOffset, head))
      if (anchor !== clampedAnchor || head !== clampedHead) {
        applyingSelectionRef.current = true
        editor.setSelection(createMonacoSelection(model, clampedAnchor, clampedHead))
        applyingSelectionRef.current = false
      }
      return {
        start: Math.min(clampedAnchor, clampedHead),
        end: Math.max(clampedAnchor, clampedHead)
      }
    }
    const activate = (): void => {
      languageProviderHandleRef.current?.activate()
      commandTarget.activate()
      onActivateRef.current(model.getValue(), clampSelection())
      revealPrefixCaret()
    }

    applyProjection()
    const initialSelection = clampSourceSelection(sourceSelection, readViewportEnd())
    editor.setSelection(createMonacoSelection(
      model,
      initialSelection?.start ?? readViewportEnd(),
      initialSelection?.end ?? readViewportEnd()
    ))
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyA, () => {
      editor.setSelection(createMonacoSelection(model, 0, readViewportEnd()))
    })

    const disposables = [
      ...registerTypstEditingCommands({
        editor,
        model,
        prepareSourceCommand: window.tylina?.documentIntelligence.prepareSourceCommand
      }),
      ...registerSourceEditorHistoryCommands({
        editor,
        undo: () => onUndoRef.current(),
        redo: () => onRedoRef.current()
      }),
      editor.onDidFocusEditorText(activate),
      editor.onMouseDown(activate),
      editor.onDidContentSizeChange(updateHeight),
      editor.onDidCompositionStart(() => {
        compositionEndPendingRef.current = 0
        compositionGateRef.current.begin(model.getVersionId())
        onCompositionStartRef.current()
      }),
      editor.onDidCompositionEnd(() => {
        const completed = compositionGateRef.current.end()
        if (!completed) return
        compositionEndPendingRef.current = completed.id
        queueMicrotask(() => {
          if (
            compositionEndPendingRef.current !== completed.id ||
            editorRef.current !== editor
          ) return
          compositionEndPendingRef.current = 0
          onCompositionEndRef.current()
          activate()
        })
      }),
      editor.onDidChangeCursorSelection(() => {
        if (
          applyingSelectionRef.current ||
          compositionGateRef.current.isActive ||
          compositionEndPendingRef.current !== 0 ||
          !editor.hasTextFocus()
        ) return
        activate()
      }),
      editor.onKeyDown((event) => {
        const selection = clampSelection()
        const endOffset = readViewportEnd()
        const atCollapsedStart = selection.start === 0 && selection.end === 0
        const atCollapsedEnd = selection.start === endOffset && selection.end === endOffset
        if (
          (event.keyCode === monaco.KeyCode.Backspace && atCollapsedStart) ||
          (event.keyCode === monaco.KeyCode.Delete && atCollapsedEnd)
        ) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        if (
          event.keyCode === monaco.KeyCode.RightArrow &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          atCollapsedEnd
        ) {
          event.preventDefault()
          event.stopPropagation()
          onExitToDocumentRef.current('right', model.getValue(), readTrackedEnd())
          return
        }
        if (
          event.keyCode === monaco.KeyCode.DownArrow
        ) {
          const suggestWidgetVisible = isSuggestWidgetVisible()
          window.cancelAnimationFrame(boundaryDownFrame)
          boundaryDownFrame = window.requestAnimationFrame(() => {
            boundaryDownFrame = 0
            if (editorRef.current !== editor) return
            const afterSelection = clampSelection()
            const currentEndOffset = readViewportEnd()
            if (shouldRequestDocumentPrefixExitAfterDown({
              beforeSelection: selection,
              afterSelection,
              selectionLine: model.getPositionAt(afterSelection.end).lineNumber,
              prefixEndLine: model.getPositionAt(currentEndOffset).lineNumber,
              altKey: event.altKey,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              shiftKey: event.shiftKey,
              suggestWidgetVisible
            })) {
              onExitToDocumentRef.current('down', model.getValue(), readTrackedEnd())
            }
          })
        }
      }),
      model.onDidChangeContent(() => {
        applyProjection()
        const endOffset = readTrackedEnd()
        onTrackedEndRef.current(model.getValue(), endOffset)
        if (editor.hasTextFocus() && !compositionGateRef.current.isActive) activate()
      })
    ]

    return () => {
      for (const disposable of disposables) disposable.dispose()
      const id = trackedRangeDecorationRef.current
      clearDocumentPrefixAreaDecorations({
        model,
        trackedRangeDecorationId: id,
        hiddenSuffixDecorations: hiddenSuffixDecorationsRef.current
      })
      trackedRangeDecorationRef.current = null
      applyProjectionRef.current = null
      revealPrefixCaretRef.current = null
      window.cancelAnimationFrame(revealCaretFrame)
      window.cancelAnimationFrame(heightFrame)
      window.cancelAnimationFrame(boundaryDownFrame)
      hiddenSuffixDecorationsRef.current = null
      overflowWidgetCommands.dispose()
      commandTarget.dispose()
      editor.dispose()
      overflowWidgetsHost.dispose()
      markerRetainer.dispose()
      compositionGateRef.current.cancel()
      compositionEndPendingRef.current = 0
      editorRef.current = null
    }
  }, [model, sourceDocument.uri])

  useEffect(() => {
    const editor = editorRef.current
    const id = trackedRangeDecorationRef.current
    if (!editor || !id) return
    const current = model.getDecorationRange(id)
    const currentEnd = current ? model.getOffsetAt(current.getEndPosition()) : -1
    if (currentEnd === range.end.offset) return
    trackedRangeDecorationRef.current = model.deltaDecorations(
      [id],
      [createTrackedPrefixDecoration(model, range.end.offset)]
    )[0]
    applyProjectionRef.current?.()
  }, [model, range.end.offset])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !active || !sourceSelection) return
    const viewportEnd = documentPrefixViewportEndOffset(
      model.getValue(),
      range.end.offset
    )
    const selection = clampSourceSelection(sourceSelection, viewportEnd)
    if (!selection) return
    applyingSelectionRef.current = true
    editor.setSelection(createMonacoSelection(model, selection.start, selection.end))
    applyingSelectionRef.current = false
  }, [active, model, range.end.offset, sourceSelection?.start, sourceSelection?.end])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !active || focusRequest <= 0) return
    languageProviderHandleRef.current?.activate()
    editor.focus()
    const viewportEnd = documentPrefixViewportEndOffset(
      model.getValue(),
      range.end.offset
    )
    const selection = clampSourceSelection(sourceSelection, viewportEnd)
    const offset = selection?.end ?? viewportEnd
    editor.revealPosition(model.getPositionAt(offset))
    revealPrefixCaretRef.current?.()
  }, [active, focusRequest, model, range.end.offset])

  useEffect(() => {
    const currentModel = editorRef.current?.getModel()
    if (!currentModel) return
    applyMonacoSourceDiagnosticMarkers({
      model: currentModel,
      sourceDocument,
      diagnosticMarkers
    })
  }, [diagnosticMarkers, sourceDocument.uri])

  useEffect(() => {
    if (active) revealPrefixCaretRef.current?.()
  }, [active, height])

  useEffect(() => {
    if (!languageServiceSession) return
    const handle = bindSourceEditorLanguageProviders({
      languageId: sourceDocument.languageId,
      binding: { sourceDocumentRef, languageServiceSessionRef, diagnosticMarkersRef }
    })
    languageProviderHandleRef.current = handle
    if (active && editorRef.current?.hasTextFocus()) handle.activate()
    return () => {
      handle.dispose()
      if (languageProviderHandleRef.current === handle) {
        languageProviderHandleRef.current = null
      }
    }
  }, [languageServiceSession, sourceDocument.languageId])

  const style: CSSProperties = { height: `${height}px` }
  return (
    <section
      className="documentPrefixArea"
      data-active={active ? 'true' : 'false'}
      data-document-interactive="true"
      data-testid="document-prefix-area"
      style={style}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div
        className="documentPrefixMonaco"
        data-testid="document-prefix-monaco"
        ref={containerRef}
      />
    </section>
  )
}

function createTrackedPrefixDecoration(
  model: monaco.editor.ITextModel,
  endOffset: number
): monaco.editor.IModelDeltaDecoration {
  return {
    range: createMonacoRange(model, 0, endOffset),
    options: {
      stickiness: monaco.editor.TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges
    }
  }
}

function createMonacoRange(
  model: monaco.editor.ITextModel,
  start: number,
  end: number
): monaco.Range {
  const startPosition = model.getPositionAt(start)
  const endPosition = model.getPositionAt(end)
  return new monaco.Range(
    startPosition.lineNumber,
    startPosition.column,
    endPosition.lineNumber,
    endPosition.column
  )
}

function createMonacoSelection(
  model: monaco.editor.ITextModel,
  anchor: number,
  head: number
): monaco.Selection {
  const anchorPosition = model.getPositionAt(anchor)
  const headPosition = model.getPositionAt(head)
  return new monaco.Selection(
    anchorPosition.lineNumber,
    anchorPosition.column,
    headPosition.lineNumber,
    headPosition.column
  )
}

function clampSourceSelection(
  selection: SourceSelection | null,
  endOffset: number
): SourceSelection | null {
  if (!selection) return null
  return {
    start: Math.max(0, Math.min(endOffset, selection.start)),
    end: Math.max(0, Math.min(endOffset, selection.end))
  }
}
