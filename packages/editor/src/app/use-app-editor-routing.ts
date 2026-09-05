import {
  useMemo,
  useEffect,
  useRef,
  type Dispatch,
  type KeyboardEvent,
  type MutableRefObject,
  type SetStateAction
} from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import type { DocumentEnterBehavior } from '@tylina/editor-host/editor-settings'
import type {
  EditorCommandsApi,
  InsertImageCommand,
  InsertMarkupCommand
} from '@tylina/editor-host/editor-commands'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorClipboardController } from '../clipboard/controller'
import { openDocumentContextMenu } from '../document/context-menu'
import { routeDocumentKeyboardEvent } from '../document/keyboard-controller'
import { createKeyboardShortcutPlatform } from '../document/keyboard-shortcuts'
import type { DocumentPlannedInputController } from '../document/use-document-planned-input'
import type { DocumentTargetResolutionController } from '../document/use-document-target-resolution'
import type { useSourceDocumentMirrorFeedback } from '../document/use-rendered-source-feedback'
import {
  clearDocumentInlineMarkupSourceProjection,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import type { SourceCommandFallback } from '../editor/source-command'
import { recordVisualSourceToolSelection } from '../editor-tools/visual-source-tool-routing'
import type { useVisualSourceTools } from '../editor-tools/visual-source-tools'
import {
  formatActiveMonacoEditor,
  selectAllInActiveMonacoEditor
} from '../source-editor/monaco/active-editor-command'
import { selectSourceEditorRange } from '../source-editor/selection'
import type { useSymbolPaletteController } from '../symbols/use-symbol-palette-controller'
import type { useBibliographyController } from '../bibliography/use-controller'
import { createDocumentSelectionLadderController } from '../document/selection-ladder-controller'
import type { SourceLensController } from '../source-lens/use-source-lens-controller'
import { selectAllInFocusedNativeEditor } from './select-all'
import { refineDocumentFormattingPlan } from '../source-editor/monaco/document-formatting'
import { formatDocumentSource } from '../source-editor/document-formatting'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useEditorCommandSubscriptions } from './use-editor-command-subscriptions'

type SourceDocumentMirror = ReturnType<typeof useSourceDocumentMirrorFeedback>
type SymbolPaletteController = ReturnType<typeof useSymbolPaletteController>
type VisualSourceTools = ReturnType<typeof useVisualSourceTools>
type BibliographyController = ReturnType<typeof useBibliographyController>

interface SourceLensKeyboardControls {
  active(): boolean
  cancel(): void
  handlePendingKey: SourceLensController['handlePendingSourceLensKey']
  openPendingTrigger(key: '$' | '#' | '@'): boolean
  insertQueuedText(text: string): boolean
  openLabelTrigger(): boolean
  openDocumentTarget(): boolean
  openSelection(): void
}

interface UseAppEditorRoutingOptions {
  sourceRepository(): MonacoWorkspaceSourceRepository
  languageServiceSession: SourceEditorLanguageServiceSession | null
  commands: EditorCommandsApi | undefined
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceSelection: SourceSelection | null
  documentEnterBehavior: DocumentEnterBehavior
  sourceLens: SourceLensKeyboardControls
  sourceCommands: DocumentSourceCommands
  documentPlannedInput: DocumentPlannedInputController
  targetResolution: DocumentTargetResolutionController
  clipboardController: EditorClipboardController
  sourceDocumentMirror: SourceDocumentMirror
  symbolPaletteController: SymbolPaletteController
  visualSourceTools: VisualSourceTools
  bibliographyController: BibliographyController
  onHistory(direction: 'undo' | 'redo'): void
  onExecuteSourceCommand(
    command: SourceCommandKind,
    fallback?: SourceCommandFallback
  ): void
  onInsertMarkup(command: InsertMarkupCommand): void
  onInsertImage(command: InsertImageCommand): void
  onTogglePreambleArea(): void
}

export function useAppEditorRouting(options: UseAppEditorRoutingOptions) {
  const formatGeneration = useRef(0)
  useEffect(() => () => { formatGeneration.current++ }, [options.languageServiceSession])
  const selectionLadderController = useMemo(
    () => createDocumentSelectionLadderController({
      api: options.documentIntelligence,
      getState: () => options.editorStateRef.current,
      setState: options.setEditorState
    }),
    [options.documentIntelligence, options.editorStateRef, options.setEditorState]
  )

  useEditorCommandSubscriptions(options.commands, {
    onUndo: () => options.onHistory('undo'),
    onRedo: () => options.onHistory('redo'),
    onSelectAll: () => {
      if (selectAllInFocusedNativeEditor()) return
      const state = options.editorStateRef.current
      if (
        (options.sourceLens.active() || state.activeEditingSurface !== 'document') &&
        selectAllInActiveMonacoEditor()
      ) return
      options.targetResolution.runAfterPendingDocumentCommands(
        selectionLadderController.selectAll
      )
    },
    onTogglePreambleArea: options.onTogglePreambleArea,
    onInsertMarkup: options.onInsertMarkup,
    onInsertImage: options.onInsertImage,
    onPaste: options.clipboardController.paste,
    onFormat: options.onExecuteSourceCommand,
    onFormatDocument: () => {
      const state = options.editorStateRef.current
      if (
        options.sourceLens.active() ||
        state.activeEditingSurface === 'source' ||
        state.activeEditingSurface === 'preamble'
      ) {
        formatActiveMonacoEditor()
      } else if (options.languageServiceSession && options.documentIntelligence) {
        const generation = ++formatGeneration.current
        void formatDocumentSource({ repository: options.sourceRepository,
          session: options.languageServiceSession, provider: options.documentIntelligence,
          getState: () => options.editorStateRef.current, setState: options.setEditorState,
          refinePlan: (path, plan) => refineDocumentFormattingPlan(options.sourceRepository().getModel(path), plan),
          isCurrent: () => formatGeneration.current === generation && !options.sourceLens.active()
        }).catch((error) => console.error('Document formatting failed', error))
      }
    }
  })

  function handleDocumentKeyDown(event: KeyboardEvent<HTMLElement>): void {
    routeDocumentKeyboardEvent(event, {
      platform: createKeyboardShortcutPlatform(),
      get selectionKind() {
        const state = options.editorStateRef.current
        const range = state.selectedSourceRange
        if (!range) return 'none'
        if (range.start.offset === range.end.offset) return 'caret'
        return (
          state.documentSelectionAnchorOffset !== null &&
          state.documentSelectionFocusOffset !== null
        ) ? 'text-selection' : 'structure-selection'
      },
      documentEnterBehavior: options.documentEnterBehavior,
      hasSourceLens: options.sourceLens.active(),
      history: options.onHistory,
      sourceCommands: {
        execute: options.onExecuteSourceCommand,
        insertLineBelow: (text) => options.sourceCommands.insertLineBelow(text),
        insertBreak: options.documentPlannedInput.insertBreak,
        insertText: options.documentPlannedInput.insertText,
        isInlineRawInputActive: options.documentPlannedInput.isInlineRawInputActive,
        isProgressiveInputActive: options.documentPlannedInput.isProgressiveInputActive,
        deleteProgressiveInputBackward:
          options.documentPlannedInput.deleteProgressiveInputBackward
      },
      targetResolution: options.targetResolution,
      sourceLens: options.sourceLens,
      expandSelection: selectionLadderController.expand,
      shrinkSelection: selectionLadderController.shrink,
      selectAll: selectionLadderController.selectAll,
      dismissInlineMarkupSource: () => {
        if (!options.editorStateRef.current.documentInlineMarkupProjection) {
          return false
        }
        options.setEditorState(clearDocumentInlineMarkupSourceProjection)
        return true
      }
    })
  }

  function handleDocumentContextMenu(): void {
    openDocumentContextMenu({
      commands: options.commands,
      state: options.editorStateRef.current,
      getState: () => options.editorStateRef.current,
      hasDocumentIntelligence: Boolean(options.documentIntelligence),
      hasSourceLens: options.sourceLens.active(),
      sourceCommands: {
        cut: () => options.targetResolution.resolveDocumentDeletion('delete'),
        paste: options.clipboardController.paste
      }
    })
  }

  function handleSourceSelection(
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void {
    options.sourceDocumentMirror.recordSourceSelection(filePath, source, selection)
    options.symbolPaletteController.recordSourceSelection(filePath, selection)
    recordVisualSourceToolSelection(options.visualSourceTools, filePath, selection)
    options.bibliographyController.recordSourceSelection(filePath, selection)
    options.setEditorState((state) =>
      selectSourceEditorRange(state, filePath, source, selection)
    )
  }

  return {
    handleDocumentContextMenu,
    handleDocumentKeyDown,
    handleSourceSelection,
    selectionLadderController
  }
}
