import type { Dispatch, KeyboardEvent, MutableRefObject, SetStateAction } from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import type { DocumentEnterBehavior } from '../../../shared/editor-settings'
import type {
  EditorCommandsApi,
  InsertImageCommand,
  InsertMarkupCommand
} from '../../../shared/editor-commands'
import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorClipboardController } from '../clipboard/controller'
import { openDocumentContextMenu } from '../document/context-menu'
import { routeDocumentKeyboardEvent } from '../document/keyboard-controller'
import type { DocumentPlannedInputController } from '../document/use-document-planned-input'
import type { DocumentTargetResolutionController } from '../document/use-document-target-resolution'
import type { useSourceDocumentMirrorFeedback } from '../document/use-rendered-source-feedback'
import {
  applyDocumentSelectAll,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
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
import { selectAllInFocusedNativeEditor } from './select-all'
import { useEditorCommandSubscriptions } from './use-editor-command-subscriptions'

type SourceDocumentMirror = ReturnType<typeof useSourceDocumentMirrorFeedback>
type SymbolPaletteController = ReturnType<typeof useSymbolPaletteController>
type VisualSourceTools = ReturnType<typeof useVisualSourceTools>
type BibliographyController = ReturnType<typeof useBibliographyController>

interface SourceLensKeyboardControls {
  active(): boolean
  cancel(): void
  openPendingTrigger(key: '$' | '#' | '@'): boolean
  openLabelTrigger(): boolean
  openDocumentTarget(): boolean
  openSelection(): void
}

interface UseAppEditorRoutingOptions {
  commands: EditorCommandsApi | undefined
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceSelection: SourceSelection | null
  documentEnterBehavior: DocumentEnterBehavior
  canOpenSourceLens: boolean
  shouldOpenSelectionLensOnEnter: boolean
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
  onExecuteSourceCommand(command: SourceCommandKind): void
  onInsertMarkup(command: InsertMarkupCommand): void
  onInsertImage(command: InsertImageCommand): void
  onTogglePrefixArea(): void
}

export function useAppEditorRouting(options: UseAppEditorRoutingOptions) {
  const selectionLadderController = createDocumentSelectionLadderController({
    api: options.documentIntelligence,
    state: options.editorState,
    setState: options.setEditorState
  })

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
      options.setEditorState(applyDocumentSelectAll)
    },
    onTogglePrefixArea: options.onTogglePrefixArea,
    onInsertMarkup: options.onInsertMarkup,
    onInsertImage: options.onInsertImage,
    onPaste: options.clipboardController.paste,
    onFormat: options.onExecuteSourceCommand,
    onFormatDocument: () => {
      const state = options.editorStateRef.current
      if (
        options.sourceLens.active() ||
        state.activeEditingSurface === 'source' ||
        state.activeEditingSurface === 'prefix'
      ) {
        formatActiveMonacoEditor()
      }
    }
  })

  function handleDocumentKeyDown(event: KeyboardEvent<HTMLElement>): void {
    routeDocumentKeyboardEvent(event, {
      hasSourceSelection: Boolean(options.sourceSelection),
      hasExpandedSourceSelection: Boolean(
        options.sourceSelection && options.sourceSelection.start !== options.sourceSelection.end
      ),
      hasDocumentTextSelection:
        options.editorState.documentSelectionAnchorOffset !== null &&
        options.editorState.documentSelectionFocusOffset !== null,
      documentEnterBehavior: options.documentEnterBehavior,
      hasSourceLens: options.sourceLens.active(),
      canOpenSourceLens: options.canOpenSourceLens,
      shouldOpenSelectionLensOnEnter: options.shouldOpenSelectionLensOnEnter,
      history: options.onHistory,
      sourceCommands: {
        execute: options.onExecuteSourceCommand,
        insertLineBelow: (text) => options.sourceCommands.insertLineBelow(text),
        insertSoftLineBreak: () => options.sourceCommands.insertText('\n'),
        insertText: options.documentPlannedInput.insertText,
        isProgressiveInputActive: options.documentPlannedInput.isProgressiveInputActive,
        deleteProgressiveInputBackward:
          options.documentPlannedInput.deleteProgressiveInputBackward
      },
      targetResolution: options.targetResolution,
      sourceLens: options.sourceLens,
      expandSelection: selectionLadderController.expand,
      shrinkSelection: selectionLadderController.shrink,
      selectAll: () => options.setEditorState(applyDocumentSelectAll)
    })
  }

  function handleDocumentContextMenu(): void {
    openDocumentContextMenu({
      commands: options.commands,
      state: options.editorStateRef.current,
      hasDocumentIntelligence: Boolean(options.documentIntelligence),
      hasSourceLens: options.sourceLens.active(),
      sourceCommands: {
        cut: () => options.sourceCommands.cut(),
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
