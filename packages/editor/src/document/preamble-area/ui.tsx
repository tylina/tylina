import { useEditorHost } from '../../app/editor-host'
import {
  scaleSourceEditorLineHeight,
  useEditorTypographyPreferences
} from '../../app/typography'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { CSSProperties, JSX } from 'react'

import type { SourceRange } from '@tylina/document-intelligence'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceSelection } from '../../editor/state'
import { setMonacoHiddenAreas } from '../../editor/source-repository/monaco-private'
import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import { MonacoCompositionGate } from '../../source-editor/monaco/composition-gate'
import { registerMonacoCommandTarget } from '../../source-editor/monaco/active-editor-command'
import { registerTypstEditingCommands } from '../../source-editor/monaco/typst-editing-commands'
import {
  bindMonacoOverflowWidgetCommands,
  createMonacoOverflowWidgetsHost
} from '../../source-editor/monaco/overflow-widgets'
import {
  configureMonaco,
  getTylinaMonacoTheme,
  TYLINA_MONACO_CARET_ANIMATION_OPTIONS,
  TYLINA_MONACO_SCROLLBAR_SIZE_PX,
  TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID
} from '../../source-editor/monaco/typst-config'
import type { SourceLensLanguageContext } from '../../source-lens/language-context'
import { bindSourceLensMonacoLanguageProviders } from '../../source-lens/monaco/language-provider-registry'
import { applyLocalizedSourceDiagnosticMarkers } from '../../source-lens/monaco/diagnostics'
import { SourceLensInputHandoffContext } from '../../source-lens/input-handoff-context'
import { acceptSourceHandoffInput } from '../../source-lens/monaco/input-handoff'
import { clearDocumentPreambleAreaDecorations } from './monaco-lifecycle'
import type { DocumentPreambleInputModel } from './input-model'
import {
  documentPreambleViewportEndOffset,
  shouldApplyDocumentPreambleSelection,
  shouldRequestDocumentPreambleExitAfterDown
} from './model'

const PREAMBLE_LINE_HEIGHT_PX = 20
const PREAMBLE_VERTICAL_PADDING_PX = 8
const PREAMBLE_MIN_HEIGHT_PX =
  PREAMBLE_LINE_HEIGHT_PX + PREAMBLE_VERTICAL_PADDING_PX * 2
const PREAMBLE_DIAGNOSTIC_MARKER_OWNER = 'tylina-preamble-lsp'

export function DocumentPreambleArea({
  inputModel,
  value,
  sessionId,
  languageContext,
  range,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  active,
  focusRequest,
  onActivate,
  onChange,
  onCancel,
  onExitToDocument
}: {
  inputModel: DocumentPreambleInputModel
  value: string
  sessionId: number
  languageContext: SourceLensLanguageContext
  range: SourceRange
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  active: boolean
  focusRequest: number
  onActivate(selection: SourceSelection): void
  onChange(source: string, endOffset: number, selection: SourceSelection): void
  onCancel(): void
  onExitToDocument(direction: 'right' | 'down'): void
}): JSX.Element {
  const host = useEditorHost()
  const { preferences: typography } = useEditorTypographyPreferences(host?.editorSettings)
  const handoffContext = useContext(SourceLensInputHandoffContext)
  const handoff = handoffContext?.handoff
  const inputPending = Boolean(handoffContext?.compositionActive ||
    (handoff?.isActive() && handoffContext?.commandsPending))
  const handoffSession = `preamble:${sessionId}`
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelRef = useRef<monaco.editor.ITextModel | null>(null)
  const applyProjectionRef = useRef<(() => void) | null>(null)
  const revealPreambleCaretRef = useRef<(() => void) | null>(null)
  const hiddenSuffixDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  const compositionGateRef = useRef(new MonacoCompositionGate())
  const compositionEndPendingRef = useRef(0)
  const applyingSelectionRef = useRef(false)
  const languageContextRef = useRef(languageContext)
  const diagnosticMarkersRef = useRef(diagnosticMarkers)
  const languageServiceSessionRef = useRef(languageServiceSession)
  const onActivateRef = useRef(onActivate)
  const onChangeRef = useRef(onChange)
  const onCancelRef = useRef(onCancel)
  const onExitToDocumentRef = useRef(onExitToDocument)
  const [height, setHeight] = useState(PREAMBLE_MIN_HEIGHT_PX)
  languageContextRef.current = languageContext
  diagnosticMarkersRef.current = diagnosticMarkers
  languageServiceSessionRef.current = languageServiceSession
  onActivateRef.current = onActivate
  onChangeRef.current = onChange
  onCancelRef.current = onCancel
  onExitToDocumentRef.current = onExitToDocument

  // Document relinquishes native input in this commit. Mount and focus Monaco
  // before the browser can deliver the next key to the detached bridge's owner.
  useLayoutEffect(() => {
    configureMonaco()
    const container = containerRef.current
    if (!container) return
    const model = inputModel.model
    monaco.editor.setModelLanguage(model, TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID)
    modelRef.current = model

    applyLocalizedSourceDiagnosticMarkers({
      model,
      context: languageContext,
      markers: diagnosticMarkers,
      owner: PREAMBLE_DIAGNOSTIC_MARKER_OWNER
    })
    const overflowWidgetsHost = createMonacoOverflowWidgetsHost({
      parent: document.body,
      owner: 'document-preamble'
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
        fontFamily: typography.sourceFontFamily,
        fontSize: typography.sourceFontSize,
        glyphMargin: false,
        inlayHints: { enabled: 'off' },
        lineDecorationsWidth: 10,
        lineHeight: scaleSourceEditorLineHeight(
          PREAMBLE_LINE_HEIGHT_PX,
          typography.sourceFontSize
        ),
        lineNumbers: 'on',
        lineNumbersMinChars: 5,
        minimap: { enabled: false },
        model,
        occurrencesHighlight: 'off',
        overviewRulerLanes: 0,
        overflowWidgetsDomNode: overflowWidgetsHost.domNode,
        padding: {
          top: PREAMBLE_VERTICAL_PADDING_PX,
          bottom: PREAMBLE_VERTICAL_PADDING_PX
        },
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
      surface: 'preamble',
      getFilePath: () => languageContextRef.current.document.filePath
    })
    const languageBinding = bindSourceLensMonacoLanguageProviders({
      languageId: TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID,
      binding: {
        modelRef,
        languageContextRef,
        languageServiceSessionRef,
        diagnosticMarkersRef
      }
    })
    let revealCaretFrame = 0
    let heightFrame = 0
    let boundaryDownFrame = 0

    const readTrackedEnd = (): number => inputModel.readEnd()
    const updateHeight = (): void => {
      window.cancelAnimationFrame(heightFrame)
      heightFrame = window.requestAnimationFrame(() => {
        if (editorRef.current !== editor) return
        setHeight(Math.max(PREAMBLE_MIN_HEIGHT_PX, Math.ceil(editor.getContentHeight())))
      })
    }
    const readViewportEnd = (): number =>
      documentPreambleViewportEndOffset(model.getValue(), readTrackedEnd())
    const isSuggestWidgetVisible = (): boolean => Boolean(
      container.querySelector('.suggest-widget.visible') ||
      overflowWidgetsHost.domNode.querySelector('.suggest-widget.visible')
    )
    const revealPreambleCaret = (): void => {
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
    revealPreambleCaretRef.current = revealPreambleCaret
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
              options: { inlineClassName: 'documentPreambleHiddenSuffix' }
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
      commandTarget.activate()
      onActivateRef.current(clampSelection())
      revealPreambleCaret()
    }
    const publishDraft = (): void => {
      onChangeRef.current(model.getValue(), readTrackedEnd(), clampSelection())
    }

    applyProjection()
    const initialSelection = clampSourceSelection(inputModel.readInitialSelection(), readViewportEnd())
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
        prepareSourceCommand: host?.documentIntelligence?.prepareSourceCommand
      }),
      editor.onDidFocusEditorText(activate),
      editor.onMouseDown(activate),
      editor.onDidContentSizeChange(updateHeight),
      editor.onDidCompositionStart(() => {
        compositionEndPendingRef.current = 0
        compositionGateRef.current.begin(model.getVersionId())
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
          publishDraft()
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
        // Monaco dispatches outside React; finish focus transfer before the next native key.
        if (event.keyCode === monaco.KeyCode.Escape) {
          event.preventDefault()
          event.stopPropagation()
          flushSync(() => onCancelRef.current())
          return
        }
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
          flushSync(() => onExitToDocumentRef.current('right'))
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
            if (shouldRequestDocumentPreambleExitAfterDown({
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
              flushSync(() => onExitToDocumentRef.current('down'))
            }
          })
        }
      }),
      model.onDidChangeContent(() => {
        applyProjection()
        if (!compositionGateRef.current.isActive) {
          publishDraft()
          if (editor.hasTextFocus()) activate()
        }
      })
    ]
    const releaseInput = inputModel.bindInput((text) => editor.trigger('tylina.document-input', 'type', { text }))

    return () => {
      releaseInput()
      for (const disposable of disposables) disposable.dispose()
      clearDocumentPreambleAreaDecorations({
        model,
        hiddenSuffixDecorations: hiddenSuffixDecorationsRef.current
      })
      applyProjectionRef.current = null
      revealPreambleCaretRef.current = null
      window.cancelAnimationFrame(revealCaretFrame)
      window.cancelAnimationFrame(heightFrame)
      window.cancelAnimationFrame(boundaryDownFrame)
      hiddenSuffixDecorationsRef.current = null
      overflowWidgetCommands.dispose()
      commandTarget.dispose()
      languageBinding.dispose()
      editor.dispose()
      overflowWidgetsHost.dispose()
      monaco.editor.setModelMarkers(model, PREAMBLE_DIAGNOSTIC_MARKER_OWNER, [])
      compositionGateRef.current.cancel()
      compositionEndPendingRef.current = 0
      editorRef.current = null
      modelRef.current = null
    }
  }, [sessionId])

  useEffect(() => {
    editorRef.current?.updateOptions({
      fontFamily: typography.sourceFontFamily,
      fontSize: typography.sourceFontSize,
      lineHeight: scaleSourceEditorLineHeight(
        PREAMBLE_LINE_HEIGHT_PX,
        typography.sourceFontSize
      )
    })
  }, [typography.sourceFontFamily, typography.sourceFontSize])

  useEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (!editor || !model || model.isDisposed() || model.getValue() !== value) return
    if (inputModel.readEnd() === range.end.offset) return
    inputModel.setEnd(range.end.offset)
    applyProjectionRef.current?.()
  }, [range.end.offset])

  useLayoutEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (!editor || !model || !active || !sourceSelection || model.getValue() !== value) return
    const viewportEnd = documentPreambleViewportEndOffset(
      model.getValue(),
      range.end.offset
    )
    const selection = clampSourceSelection(sourceSelection, viewportEnd)
    if (!selection) return
    const currentSelection = createSourceSelectionFromMonacoSelection(model, editor.getSelection())
    if (!shouldApplyDocumentPreambleSelection({
      current: currentSelection,
      requested: selection
    })) return
    applyingSelectionRef.current = true
    editor.setSelection(createMonacoSelection(model, selection.start, selection.end))
    applyingSelectionRef.current = false
  }, [active, range.end.offset, sourceSelection?.start, sourceSelection?.end])

  useLayoutEffect(() => {
    const editor = editorRef.current
    const model = modelRef.current
    if (!editor || !model || !active || focusRequest <= 0 || inputPending) return
    editor.focus()
    const viewportEnd = documentPreambleViewportEndOffset(
      model.getValue(),
      range.end.offset
    )
    const selection = clampSourceSelection(sourceSelection, viewportEnd)
    const offset = selection?.end ?? viewportEnd
    editor.revealPosition(model.getPositionAt(offset))
    revealPreambleCaretRef.current?.()
    // A provider-confirmed leading selection can redirect Lens activation here.
    if (handoff?.isActive()) {
      handoff.open(handoffSession)
      return handoff.attach(handoffSession, (input) => acceptSourceHandoffInput(editor, input))
    }
  }, [active, focusRequest, range.end.offset, inputPending, handoff, handoffSession])

  useLayoutEffect(() => () => {
    if (handoff?.isSession(handoffSession)) handoff.cancel()
  }, [active, handoff, handoffSession])

  useEffect(() => {
    const currentModel = modelRef.current
    if (!currentModel) return
    applyLocalizedSourceDiagnosticMarkers({
      model: currentModel,
      context: languageContext,
      markers: diagnosticMarkers,
      owner: PREAMBLE_DIAGNOSTIC_MARKER_OWNER
    })
  }, [diagnosticMarkers, languageContext])

  useEffect(() => {
    if (active) revealPreambleCaretRef.current?.()
  }, [active, height])

  const style: CSSProperties = { height: `${height}px` }
  return (
    <section
      className="documentPreambleArea"
      data-active={active ? 'true' : 'false'}
      data-document-interactive="true"
      data-testid="document-preamble-area"
      style={style}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div
        className="documentPreambleMonaco"
        data-testid="document-preamble-monaco"
        ref={containerRef}
      />
    </section>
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

function createSourceSelectionFromMonacoSelection(
  model: monaco.editor.ITextModel,
  selection: monaco.Selection | null
): SourceSelection | null {
  if (!selection) return null
  return {
    start: model.getOffsetAt(selection.getStartPosition()),
    end: model.getOffsetAt(selection.getEndPosition())
  }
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
