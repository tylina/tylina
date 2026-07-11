import {
  createCollapsedSourceRange,
  lineEndOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset
} from '../source-text'
import {
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  type SourceSelection
} from '../source-pane'
import type {
  DocumentCompositionPreviewPatch,
  DocumentDeletionDirection,
  DocumentDeletionGranularity,
  EditorState
} from '../types'
import { isDocumentCompositionPreviewPatch } from '../pending-source-patch'
import { projectWorkspaceSourceSnapshot } from './editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from './monaco-workspace-source-repository'
import type { WorkspaceSourceEditResult } from './types'

interface AcceptedSelection {
  workspaceId: string
  workspaceRevision: number
  filePath: string
  selection: SourceSelection
}

interface DocumentSourceCommandContext {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  workspaceId: string
  workspaceRevision: number
  filePath: string
  fileVersion: number
  source: string
  selection: SourceSelection
}

export class DocumentSourceCommands {
  readonly #repository: () => MonacoWorkspaceSourceRepository
  readonly #getState: () => EditorState
  readonly #setState: (update: (state: EditorState) => EditorState) => void
  #acceptedSelection: AcceptedSelection | null = null
  #compositionContext: DocumentSourceCommandContext | null = null

  constructor({
    repository,
    getState,
    setState
  }: {
    repository: () => MonacoWorkspaceSourceRepository
    getState: () => EditorState
    setState: (update: (state: EditorState) => EditorState) => void
  }) {
    this.#repository = repository
    this.#getState = getState
    this.#setState = setState
  }

  insertText(text: string): WorkspaceSourceEditResult | null {
    if (!text) {
      return null
    }
    const context = this.#createContext()
    if (!context) {
      return null
    }
    return this.#apply(context, {
      start: context.selection.start,
      end: context.selection.end,
      insert: text,
      operation: text === '\n' ? { kind: 'standalone' } : { kind: 'typing', text }
    })
  }

  insertLineBelow(): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context) {
      return null
    }
    const offset = lineEndOffset(context.source, context.selection.end)
    return this.#apply(context, {
      start: offset,
      end: offset,
      insert: '\n',
      operation: { kind: 'standalone' }
    })
  }

  paste(text: string): WorkspaceSourceEditResult | null {
    if (!text) {
      return null
    }
    const context = this.#createContext()
    if (!context) {
      return null
    }
    return this.#apply(context, {
      start: context.selection.start,
      end: context.selection.end,
      insert: text,
      operation: { kind: 'standalone' }
    })
  }

  cut(): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context || context.selection.start === context.selection.end) {
      return null
    }
    return this.#apply(context, {
      start: context.selection.start,
      end: context.selection.end,
      insert: '',
      operation: { kind: 'standalone' }
    })
  }

  delete(
    direction: DocumentDeletionDirection,
    granularity: DocumentDeletionGranularity = 'character'
  ): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context) {
      return null
    }
    const { selection, source } = context
    if (selection.start !== selection.end) {
      return this.#apply(context, {
        start: selection.start,
        end: selection.end,
        insert: '',
        operation: { kind: 'standalone' }
      })
    }

    if (direction === 'backspace') {
      if (selection.start === 0) {
        return null
      }
      const start =
        granularity === 'word'
          ? previousDocumentWordBoundaryOffset(source, selection.start)
          : previousSourceOffset(source, selection.start)
      return this.#apply(context, {
        start,
        end: selection.end,
        insert: '',
        operation:
          granularity === 'word'
            ? { kind: 'standalone' }
            : {
                kind: 'delete-left',
                crossesLineBoundary: source.slice(start, selection.end).includes('\n')
              }
      })
    }

    if (selection.end === source.length) {
      return null
    }
    const end = nextSourceOffset(source, selection.end)
    return this.#apply(context, {
      start: selection.start,
      end,
      insert: '',
      operation: {
        kind: 'delete-right',
        crossesLineBoundary: source.slice(selection.start, end).includes('\n')
      }
    })
  }

  commitComposition(text: string): WorkspaceSourceEditResult | null {
    const context = this.#compositionContext
    this.#compositionContext = null
    if (!text || !context) {
      this.cancelComposition()
      return null
    }
    const currentSnapshot = context.repository.getSnapshot()
    if (
      currentSnapshot.id !== context.workspaceId ||
      currentSnapshot.revision !== context.workspaceRevision
    ) {
      this.cancelComposition()
      return null
    }
    return this.#apply(context, {
      start: context.selection.start,
      end: context.selection.end,
      insert: text,
      operation: { kind: 'standalone' }
    })
  }

  beginComposition(): boolean {
    const context = this.#createContext()
    if (!context) {
      return false
    }
    this.#compositionContext = context
    return true
  }

  updateComposition(text: string): void {
    const context = this.#compositionContext
    if (!context) {
      return
    }
    if (!text) {
      this.cancelComposition()
      return
    }

    const draftSource =
      context.source.slice(0, context.selection.start) +
      text +
      context.source.slice(context.selection.end)
    const selectedSourceRange = createCollapsedSourceRange({
      source: draftSource,
      mainFilePath: context.filePath,
      offset: context.selection.start + text.length
    })
    this.#setState((state) => {
      const activePatch = isDocumentCompositionPreviewPatch(state.pendingSourcePatch)
        ? state.pendingSourcePatch
        : null
      const pendingSourcePatch: DocumentCompositionPreviewPatch = activePatch
        ? { ...activePatch, draftSource, selectedSourceRange }
        : {
            kind: 'document-composition-preview',
            originalSource: context.source,
            draftSource,
            sourceRange: createSourceRangeForSelection({
              source: context.source,
              mainFilePath: context.filePath,
              selection: context.selection
            })!,
            selectedSourceRange,
            originalPreview: state.preview,
            originalRenderGeneration: state.workspace.renderGeneration,
            originalCompileStatus: state.compileStatus,
            originalSelectedRenderedPositions: state.selectedRenderedPositions,
            originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes
          }

      return {
        ...state,
        pendingSourcePatch,
        compileError: null,
        selectedSourceRange,
        selectionLadderStack: [],
        selectedRenderedPositions: [],
        selectedRenderedSelectionBoxes: []
      }
    })
  }

  cancelComposition(): void {
    this.#compositionContext = null
    this.#setState((state) => {
      if (!isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
        return state
      }
      const patch = state.pendingSourcePatch
      return {
        ...state,
        workspace: {
          ...state.workspace,
          renderGeneration: patch.originalRenderGeneration
        },
        pendingSourcePatch: null,
        compileStatus: patch.originalCompileStatus,
        compileError: null,
        selectedSourceRange: patch.sourceRange,
        selectionLadderStack: [],
        selectedRenderedPositions: patch.originalSelectedRenderedPositions,
        selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes,
        preview: patch.originalPreview
      }
    })
  }

  reset(): void {
    this.#acceptedSelection = null
    this.#compositionContext = null
  }

  #createContext(): DocumentSourceCommandContext | null {
    const state = this.#getState()
    if (
      state.documentInvisibleSourceTarget ||
      !(
        state.mode === 'document' ||
        (state.mode === 'split' && state.activeEditingSurface === 'document')
      )
    ) {
      return null
    }

    const repository = this.#repository()
    const snapshot = repository.getSnapshot()
    const filePath = snapshot.mainFilePath
    const file = snapshot.files.get(filePath)
    if (!file) {
      return null
    }
    const source = file.text.getText()
    const selection =
      this.#acceptedSelection?.workspaceId === snapshot.id &&
      this.#acceptedSelection.workspaceRevision === snapshot.revision &&
      this.#acceptedSelection.filePath === filePath
        ? this.#acceptedSelection.selection
        : createSourceSelectionForRange({
            source,
            mainFilePath: filePath,
            selectedSourceRange: state.selectedSourceRange
          })
    if (!selection) {
      return null
    }

    return {
      state,
      repository,
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: file.version,
      source,
      selection
    }
  }

  #apply(
    context: DocumentSourceCommandContext,
    edit: {
      start: number
      end: number
      insert: string
      operation:
        | { kind: 'typing'; text: string }
        | { kind: 'delete-left'; crossesLineBoundary?: boolean }
        | { kind: 'delete-right'; crossesLineBoundary?: boolean }
        | { kind: 'standalone' }
    }
  ): WorkspaceSourceEditResult {
    const nextSource =
      context.source.slice(0, edit.start) +
      edit.insert +
      context.source.slice(edit.end)
    const afterOffset = edit.start + edit.insert.length
    const result = context.repository.applyDocumentTextEdit({
      workspaceId: context.workspaceId,
      workspaceRevision: context.workspaceRevision,
      filePath: context.filePath,
      fileVersion: context.fileVersion,
      edits: [{ start: edit.start, end: edit.end, insert: edit.insert }],
      operation: edit.operation,
      beforeSelection: {
        anchor: context.selection.start,
        head: context.selection.end
      },
      afterSelection: { anchor: afterOffset, head: afterOffset }
    })

    if (result.status !== 'applied') {
      this.#acceptedSelection = null
      return result
    }

    this.#acceptedSelection = {
      workspaceId: result.snapshot.id,
      workspaceRevision: result.snapshot.revision,
      filePath: context.filePath,
      selection: { start: afterOffset, end: afterOffset }
    }
    const selectedSourceRange = createCollapsedSourceRange({
      source: nextSource,
      mainFilePath: context.filePath,
      offset: afterOffset
    })
    this.#setState((state) => ({
      ...projectWorkspaceSourceSnapshot(state, result.snapshot),
      pendingSourcePatch: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentStructureSelectionReturnTarget: null,
      documentInvisibleSourceTarget: null,
      documentProviderCoarseTarget: null,
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }))
    return result
  }
}
