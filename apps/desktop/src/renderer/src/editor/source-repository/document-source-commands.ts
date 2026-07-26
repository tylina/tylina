import {
  createCollapsedSourceRange,
  lineEndOffset
} from '../source-text'
import { normalizeSourceInsertionLineEndings } from '../source-line-endings'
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
import { projectWorkspaceSourceSnapshot } from './editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from './monaco-workspace-source-repository'
import type { WorkspaceSourceEditResult, WorkspaceSourceResource } from './types'
import type { DocumentHistoryGroup } from './monaco-document-history'
import { applyDocumentPlaceholderAnchorRange } from '../state/document-targets'
import type { InsertMarkupCommand } from '../../../../shared/editor-commands'
import type { SourceCommandPlan } from '@tylina/document-intelligence'
import { createInsertMenuEdit } from '../insert-menu'
import { createDocumentSourceDeletionEdit } from './document-source-deletion'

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

interface DocumentCompositionContext extends DocumentSourceCommandContext {
  sessionId: number
}

export class DocumentSourceCommands {
  readonly #repository: () => MonacoWorkspaceSourceRepository
  readonly #getState: () => EditorState
  readonly #setState: (update: (state: EditorState) => EditorState) => void
  #acceptedSelection: AcceptedSelection | null = null
  #compositionContext: DocumentCompositionContext | null = null
  #compositionSequence = 0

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

  insertText(
    text: string,
    { historyGroup }: { historyGroup?: DocumentHistoryGroup } = {}
  ): WorkspaceSourceEditResult | null {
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
      operation: historyGroup
        ? { kind: 'typing', text, group: historyGroup }
        : text.includes('\n')
          ? { kind: 'standalone' }
          : { kind: 'typing', text }
    })
  }

  replaceSelection(text: string): WorkspaceSourceEditResult | null {
    const context = this.#createContext({ allowSemanticTarget: true })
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

  insertMarkup(command: InsertMarkupCommand): WorkspaceSourceEditResult | null {
    const context = this.#createContext({ allowSemanticTarget: true })
    if (!context) {
      return null
    }
    const edit = createInsertMenuEdit({
      command,
      source: context.source,
      start: context.selection.start,
      end: context.selection.end
    })
    return this.#apply(context, {
      start: edit.start,
      end: edit.end,
      insert: edit.replacement,
      operation: { kind: 'standalone' },
      afterSelection: {
        start: edit.selectionStart,
        end: edit.selectionEnd
      }
    })
  }

  applySourceCommandPlan({
    expectedSource,
    expectedSelection,
    plan,
    historyGroup
  }: {
    expectedSource: string
    expectedSelection: SourceSelection
    plan: SourceCommandPlan
    historyGroup?: DocumentHistoryGroup
  }): WorkspaceSourceEditResult | null {
    const context = this.#createContext({ allowSemanticTarget: true })
    if (
      !context ||
      context.source !== expectedSource ||
      !isSameSourceSelection(context.selection, expectedSelection)
    ) {
      return null
    }
    const nextSource = applySourceCommandEdits(context.source, plan)
    if (nextSource === null) return null
    return this.#applyEdits(context, {
      edits: plan.edits.map((edit) => ({
        start: edit.startOffset,
        end: edit.endOffset,
        insert: edit.replacement
      })),
      operation: historyGroup
        ? {
            kind: 'typing',
            text: plan.edits.map((edit) => edit.replacement).join(''),
            group: historyGroup
          }
        : { kind: 'standalone' },
      afterSelection: {
        start: plan.selectionStartOffset,
        end: plan.selectionEndOffset
      },
      nextSource
    })
  }

  applySourceCommandPlanPreservingSelection({
    expectedSource,
    plan,
    historyGroup
  }: {
    expectedSource: string
    plan: SourceCommandPlan
    historyGroup?: DocumentHistoryGroup
  }): WorkspaceSourceEditResult | null {
    const context = this.#createContext({ allowSemanticTarget: true })
    if (!context || context.source !== expectedSource) {
      return null
    }
    const nextSource = applySourceCommandEdits(context.source, plan)
    if (nextSource === null) return null
    return this.#applyEdits(context, {
      edits: plan.edits.map((edit) => ({
        start: edit.startOffset,
        end: edit.endOffset,
        insert: edit.replacement
      })),
      operation: {
        kind: 'typing',
        text: plan.edits.map((edit) => edit.replacement).join(''),
        group: historyGroup
      },
      afterSelection: transformSelectionForSourceCommand(context.selection, plan),
      nextSource
    })
  }

  applySourceCommandPlanAtCapturedRange({
    filePath,
    expectedSource,
    expectedRevision,
    plan,
    usePlaceholderAnchor = false
  }: {
    filePath: string
    expectedSource: string
    expectedRevision: number
    plan: SourceCommandPlan
    usePlaceholderAnchor?: boolean
  }): WorkspaceSourceEditResult | null {
    const state = this.#getState()
    if (
      state.sourceLensPreview ||
      state.sourceComposition ||
      state.documentNodeDragPreview ||
      state.activeEditingSurface !== 'document' ||
      !(state.mode === 'document' || state.mode === 'split')
    ) {
      return null
    }
    const repository = this.#repository()
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(filePath)
    if (
      snapshot.revision !== expectedRevision ||
      !file ||
      file.text.getText() !== expectedSource
    ) {
      return null
    }
    const nextSource = applySourceCommandEdits(expectedSource, plan)
    if (nextSource === null) return null
    const context: DocumentSourceCommandContext = {
      state,
      repository,
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: file.version,
      source: expectedSource,
      selection: {
        start: plan.selectionStartOffset,
        end: plan.selectionEndOffset
      }
    }
    return this.#applyEdits(context, {
      edits: plan.edits.map((edit) => ({
        start: edit.startOffset,
        end: edit.endOffset,
        insert: edit.replacement
      })),
      operation: { kind: 'standalone' },
      afterSelection: {
        start: plan.selectionStartOffset,
        end: plan.selectionEndOffset
      },
      nextSource,
      usePlaceholderAnchor
    })
  }

  applyPlannedInput({
    filePath,
    startOffset,
    expectedSource,
    replacement,
    selectionOffset
  }: {
    filePath: string
    startOffset: number
    expectedSource: string
    replacement: string
    selectionOffset: number
  }): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    const endOffset = startOffset + expectedSource.length
    const ownsCollapsedCaret =
      context?.selection.start === endOffset && context.selection.end === endOffset
    const ownsExactRange =
      context?.selection.start === startOffset && context.selection.end === endOffset
    if (
      !context ||
      context.filePath !== filePath ||
      (!ownsCollapsedCaret && !ownsExactRange) ||
      context.source.slice(startOffset, endOffset) !== expectedSource ||
      selectionOffset < 0 ||
      selectionOffset > replacement.length
    ) {
      return null
    }

    return this.#apply(context, {
      start: startOffset,
      end: endOffset,
      insert: replacement,
      operation: { kind: 'typing', text: replacement },
      afterSelection: {
        start: startOffset + selectionOffset,
        end: startOffset + selectionOffset
      },
      usePlaceholderAnchor: true
    })
  }

  wrapSelection(marker: '*' | '_' | '`'): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context) {
      return null
    }
    const selectedText = context.source.slice(
      context.selection.start,
      context.selection.end
    )
    const insert = `${marker}${selectedText}${marker}`
    const afterSelection =
      context.selection.start === context.selection.end
        ? {
            start: context.selection.start + marker.length,
            end: context.selection.start + marker.length
          }
        : {
            start: context.selection.start,
            end: context.selection.start + insert.length
          }
    return this.#apply(context, {
      start: context.selection.start,
      end: context.selection.end,
      insert,
      operation: { kind: 'standalone' },
      afterSelection,
      usePlaceholderAnchor: context.selection.start === context.selection.end
    })
  }

  unwrapPair(
    pairRange: NonNullable<EditorState['selectedSourceRange']>,
    contentRange: NonNullable<EditorState['selectedSourceRange']>
  ): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context || pairRange.filePath !== context.filePath) {
      return null
    }
    const pairSelection = createSourceSelectionForRange({
      source: context.source,
      mainFilePath: context.filePath,
      selectedSourceRange: pairRange
    })
    const contentSelection = createSourceSelectionForRange({
      source: context.source,
      mainFilePath: context.filePath,
      selectedSourceRange: contentRange
    })
    if (
      !pairSelection ||
      !contentSelection ||
      pairSelection.start > contentSelection.start ||
      contentSelection.end > pairSelection.end
    ) {
      return null
    }
    const content = context.source.slice(contentSelection.start, contentSelection.end)
    return this.#apply(context, {
      start: pairSelection.start,
      end: pairSelection.end,
      insert: content,
      operation: { kind: 'standalone' },
      afterSelection: {
        start: pairSelection.start,
        end: pairSelection.start + content.length
      }
    })
  }

  deleteRange(
    range: NonNullable<EditorState['selectedSourceRange']>
  ): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context || range.filePath !== context.filePath) {
      return null
    }
    const selection = createSourceSelectionForRange({
      source: context.source,
      mainFilePath: context.filePath,
      selectedSourceRange: range
    })
    if (!selection) {
      return null
    }
    return this.#apply(context, {
      start: selection.start,
      end: selection.end,
      insert: '',
      operation: { kind: 'standalone' },
      afterSelection: { start: selection.start, end: selection.start }
    })
  }

  insertLineBelow(text: '\n' | '\n\n' = '\n'): WorkspaceSourceEditResult | null {
    const context = this.#createContext()
    if (!context) {
      return null
    }
    const offset = lineEndOffset(context.source, context.selection.end)
    return this.#apply(context, {
      start: offset,
      end: offset,
      insert: text,
      operation: { kind: 'standalone' }
    })
  }

  paste(text: string): WorkspaceSourceEditResult | null {
    if (!text) {
      return null
    }
    const context = this.#createContext({ allowSemanticTarget: true })
    if (!context) {
      return null
    }
    return this.#apply(context, {
      start: context.selection.start,
      end: context.selection.end,
      insert: text,
      operation: { kind: 'standalone' },
      afterSelection: {
        start: context.selection.start,
        end: context.selection.start + text.length
      }
    })
  }

  pasteWithResources(
    text: string,
    resources: readonly WorkspaceSourceResource[]
  ): WorkspaceSourceEditResult | null {
    if (!text || resources.length === 0) return this.paste(text)
    const context = this.#createContext({ allowSemanticTarget: true })
    if (!context) return null
    return this.#pasteWithResources(context, text, resources)
  }

  pasteAtCapturedRange({
    text,
    filePath,
    start,
    end,
    expectedSource,
    expectedRevision,
    resources = []
  }: {
    text: string
    filePath: string
    start: number
    end: number
    expectedSource: string
    expectedRevision: number
    resources?: readonly WorkspaceSourceResource[]
  }): WorkspaceSourceEditResult | null {
    if (
      !text ||
      start < 0 ||
      end < start ||
      end > expectedSource.length
    ) return null
    const repository = this.#repository()
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(filePath)
    if (
      snapshot.revision !== expectedRevision ||
      !file ||
      file.text.getText() !== expectedSource
    ) return null
    const context: DocumentSourceCommandContext = {
      state: this.#getState(),
      repository,
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: file.version,
      source: expectedSource,
      selection: { start, end }
    }
    if (resources.length > 0) {
      return this.#pasteWithResources(context, text, resources)
    }
    return this.#apply(context, {
      start,
      end,
      insert: text,
      operation: { kind: 'standalone' },
      afterSelection: { start, end: start + text.length }
    })
  }

  #pasteWithResources(
    context: DocumentSourceCommandContext,
    text: string,
    resources: readonly WorkspaceSourceResource[]
  ): WorkspaceSourceEditResult | null {
    const afterSelection = {
      start: context.selection.start,
      end: context.selection.start + text.length
    }
    const nextSource =
      context.source.slice(0, context.selection.start) +
      text +
      context.source.slice(context.selection.end)
    const result = context.repository.applyWorkspaceTextEdit({
      workspaceId: context.workspaceId,
      workspaceRevision: context.workspaceRevision,
      label: 'Paste rich text',
      code: 'tylina.clipboard.paste-rich-text',
      files: [{
        filePath: context.filePath,
        fileVersion: context.fileVersion,
        edits: [{
          start: context.selection.start,
          end: context.selection.end,
          insert: text
        }]
      }],
      resources
    })
    if (result.status !== 'applied') {
      this.#acceptedSelection = null
      return result
    }
    this.#projectAppliedEdit({
      context,
      result,
      nextSource,
      afterSelection
    })
    return result
  }

  cut(): WorkspaceSourceEditResult | null {
    const context = this.#createContext({ allowSemanticTarget: true })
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
    const edit = createDocumentSourceDeletionEdit({
      source,
      selection,
      direction,
      granularity
    })
    if (!edit) return null

    return this.#apply(context, {
      start: edit.start,
      end: edit.end,
      insert: '',
      operation:
        selection.start !== selection.end || granularity === 'word'
          ? { kind: 'standalone' }
          : direction === 'backspace'
            ? {
                kind: 'delete-left',
                crossesLineBoundary: source.slice(edit.start, edit.end).includes('\n')
              }
            : {
                kind: 'delete-right',
                crossesLineBoundary: source.slice(edit.start, edit.end).includes('\n')
              }
    })
  }

  commitComposition(
    text: string,
    { historyGroup }: { historyGroup?: DocumentHistoryGroup } = {}
  ): WorkspaceSourceEditResult | null {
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
      operation: historyGroup
        ? { kind: 'typing', text, group: historyGroup }
        : { kind: 'standalone' }
    })
  }

  finishInputHistory(filePath: string): void {
    this.#repository().finishDocumentTextHistory(filePath)
  }

  beginComposition(): boolean {
    const context = this.#createContext()
    if (!context) {
      return false
    }
    this.#compositionSequence += 1
    this.#compositionContext = {
      ...context,
      sessionId: this.#compositionSequence
    }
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
      const activePatch = state.documentComposition
      if (
        activePatch?.sessionId === context.sessionId &&
        activePatch.draftSource === draftSource
      ) {
        return state
      }
      const documentComposition: DocumentCompositionPreviewPatch =
        activePatch?.sessionId === context.sessionId
          ? {
              ...activePatch,
              draftRevision: activePatch.draftRevision + 1,
              draftSource,
              selectedSourceRange
            }
          : {
              kind: 'document-composition-preview',
              sessionId: context.sessionId,
              draftRevision: 1,
              filePath: context.filePath,
              originalSource: context.source,
              draftSource,
              sourceRange: createSourceRangeForSelection({
                source: context.source,
                mainFilePath: context.filePath,
                selection: context.selection
              })!,
              selectedSourceRange,
              originalCompileStatus: state.compileStatus,
              originalSelectedRenderedPositions: state.selectedRenderedPositions,
              originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes
            }

      return {
        ...state,
        documentNodeDragPreview: null,
        documentComposition,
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
      if (!state.documentComposition) {
        return state
      }
      const patch = state.documentComposition
      return {
        ...state,
        documentComposition: null,
        compileStatus: state.preview.kind === 'loading'
          ? 'first-render-pending'
          : 'compiling',
        compileError: null,
        selectedSourceRange: patch.sourceRange,
        selectionLadderStack: [],
        selectedRenderedPositions: patch.originalSelectedRenderedPositions,
        selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes
      }
    })
  }

  reset(): void {
    this.#acceptedSelection = null
    this.#compositionContext = null
  }

  #createContext({
    allowSemanticTarget = false
  }: { allowSemanticTarget?: boolean } = {}): DocumentSourceCommandContext | null {
    const state = this.#getState()
    if (
      (!allowSemanticTarget &&
        (state.documentInvisibleSourceTarget || state.documentProviderCoarseTarget)) ||
      state.sourceLensPreview ||
      state.sourceComposition ||
      state.documentNodeDragPreview ||
      !(
        (state.mode === 'document' || state.mode === 'split') &&
        state.activeEditingSurface === 'document'
      )
    ) {
      return null
    }

    const repository = this.#repository()
    const snapshot = repository.getSnapshot()
    const filePath = state.selectedSourceRange?.filePath
    if (!filePath) {
      return null
    }
    const file = snapshot.files.get(filePath)
    if (!file) {
      return null
    }
    const source = file.text.getText()
    const stateSelection = createSourceSelectionForRange({
      source,
      mainFilePath: filePath,
      selectedSourceRange: state.selectedSourceRange
    })
    const hasCurrentAcceptedSelection =
      this.#acceptedSelection?.workspaceId === snapshot.id &&
      this.#acceptedSelection.workspaceRevision === snapshot.revision &&
      this.#acceptedSelection.filePath === filePath
    const stateHasProjectedAcceptedRevision =
      state.workspace.sourceRevision === snapshot.revision
    if (
      hasCurrentAcceptedSelection &&
      stateHasProjectedAcceptedRevision &&
      (!stateSelection ||
        !isSameSourceSelection(stateSelection, this.#acceptedSelection!.selection))
    ) {
      this.#acceptedSelection = null
    }
    const selection =
      hasCurrentAcceptedSelection && this.#acceptedSelection
        ? this.#acceptedSelection.selection
        : stateSelection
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
        | { kind: 'typing'; text: string; group?: DocumentHistoryGroup }
        | { kind: 'delete-left'; crossesLineBoundary?: boolean }
        | { kind: 'delete-right'; crossesLineBoundary?: boolean }
        | { kind: 'standalone' }
      afterSelection?: SourceSelection
      usePlaceholderAnchor?: boolean
    }
  ): WorkspaceSourceEditResult {
    const requestedAfterSelection = edit.afterSelection ?? {
      start: edit.start + edit.insert.length,
      end: edit.start + edit.insert.length
    }
    const normalized = normalizeSourceInsertionLineEndings({
      insert: edit.insert,
      lineEnding: context.repository.getModel(context.filePath).getEOL(),
      startOffset: edit.start,
      afterSelection: requestedAfterSelection
    })
    const nextSource =
      context.source.slice(0, edit.start) +
      normalized.insert +
      context.source.slice(edit.end)
    return this.#applyEdits(context, {
      edits: [{ start: edit.start, end: edit.end, insert: normalized.insert }],
      operation: edit.operation.kind === 'typing'
        ? { ...edit.operation, text: normalized.insert }
        : edit.operation,
      afterSelection: normalized.afterSelection,
      nextSource,
      usePlaceholderAnchor: edit.usePlaceholderAnchor
    })
  }

  #applyEdits(
    context: DocumentSourceCommandContext,
    edit: {
      edits: Array<{ start: number; end: number; insert: string }>
      operation:
        | { kind: 'typing'; text: string; group?: DocumentHistoryGroup }
        | { kind: 'delete-left'; crossesLineBoundary?: boolean }
        | { kind: 'delete-right'; crossesLineBoundary?: boolean }
        | { kind: 'standalone' }
      afterSelection: SourceSelection
      nextSource: string
      usePlaceholderAnchor?: boolean
    }
  ): WorkspaceSourceEditResult {
    const result = context.repository.applyDocumentTextEdit({
      workspaceId: context.workspaceId,
      workspaceRevision: context.workspaceRevision,
      filePath: context.filePath,
      fileVersion: context.fileVersion,
      edits: edit.edits,
      operation: edit.operation,
      beforeSelection: {
        anchor: context.selection.start,
        head: context.selection.end
      },
      afterSelection: {
        anchor: edit.afterSelection.start,
        head: edit.afterSelection.end
      }
    })

    if (result.status !== 'applied') {
      this.#acceptedSelection = null
      return result
    }

    this.#projectAppliedEdit({
      context,
      result,
      nextSource: edit.nextSource,
      afterSelection: edit.afterSelection,
      usePlaceholderAnchor: edit.usePlaceholderAnchor
    })
    return result
  }

  #projectAppliedEdit({
    context,
    result,
    nextSource,
    afterSelection,
    usePlaceholderAnchor
  }: {
    context: DocumentSourceCommandContext
    result: Extract<WorkspaceSourceEditResult, { snapshot: unknown }>
    nextSource: string
    afterSelection: SourceSelection
    usePlaceholderAnchor?: boolean
  }): void {
    this.#acceptedSelection = {
      workspaceId: result.snapshot.id,
      workspaceRevision: result.snapshot.revision,
      filePath: context.filePath,
      selection: afterSelection
    }
    const selectedSourceRange = createSourceRangeForSelection({
      source: nextSource,
      mainFilePath: context.filePath,
      selection: afterSelection
    })
    if (!selectedSourceRange) {
      throw new Error('Expected Document command after-selection to resolve')
    }
    this.#setState((state) => {
      const nextState = {
        ...projectWorkspaceSourceSnapshot(state, result.snapshot),
        documentNodeDragPreview: null,
        documentComposition: null,
        documentAnchor: null,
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
      }
      return usePlaceholderAnchor
        ? applyDocumentPlaceholderAnchorRange(nextState, selectedSourceRange)
        : nextState
    })
  }
}

function applySourceCommandEdits(source: string, plan: SourceCommandPlan): string | null {
  const edits = [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)
  let nextSource = source
  let previousStart = source.length + 1
  for (const edit of edits) {
    if (
      edit.startOffset < 0 ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > source.length ||
      edit.endOffset > previousStart
    ) return null
    nextSource =
      nextSource.slice(0, edit.startOffset) +
      edit.replacement +
      nextSource.slice(edit.endOffset)
    previousStart = edit.startOffset
  }
  if (
    plan.selectionStartOffset < 0 ||
    plan.selectionEndOffset < plan.selectionStartOffset ||
    plan.selectionEndOffset > nextSource.length
  ) return null
  return nextSource
}

function transformSelectionForSourceCommand(
  selection: SourceSelection,
  plan: SourceCommandPlan
): SourceSelection {
  return {
    start: transformOffsetForSourceCommand(selection.start, plan),
    end: transformOffsetForSourceCommand(selection.end, plan)
  }
}

function transformOffsetForSourceCommand(
  offset: number,
  plan: SourceCommandPlan
): number {
  let delta = 0
  for (const edit of [...plan.edits].sort((left, right) => left.startOffset - right.startOffset)) {
    if (offset < edit.startOffset) break
    if (offset < edit.endOffset) {
      return edit.startOffset + delta + Math.min(
        offset - edit.startOffset,
        edit.replacement.length
      )
    }
    delta += edit.replacement.length - (edit.endOffset - edit.startOffset)
  }
  return offset + delta
}

function isSameSourceSelection(left: SourceSelection, right: SourceSelection): boolean {
  return left.start === right.start && left.end === right.end
}
