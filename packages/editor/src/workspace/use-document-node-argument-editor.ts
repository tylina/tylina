import { useCallback, useMemo } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import {
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import {
  createDocumentFunctionArgumentDraft,
  isDocumentFunctionArgumentInlineEditable
} from '../document/use-document-function-argument-editor'
import type { SourceLensDraft } from '../source-lens/model'
import { hasTransientDocumentNodeEditing } from './document-node-action-state'

export type DocumentNodeArgumentEditOutcome =
  | { status: 'opened' }
  | { status: 'unavailable' }
  | { status: 'stale' }
  | { status: 'blocked' }

export interface DocumentNodeArgumentEditor {
  editArgument(node: DocumentNode): DocumentNodeArgumentEditOutcome
}

export function useDocumentNodeArgumentEditor({
  editorStateRef,
  setEditorState,
  hasActiveSourceLens,
  sourceRepository,
  onBeforeOpen,
  openSourceLensDraft
}: {
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasActiveSourceLens: () => boolean
  sourceRepository(): MonacoWorkspaceSourceRepository
  onBeforeOpen(): void
  openSourceLensDraft(draft: SourceLensDraft): void
}): DocumentNodeArgumentEditor {
  const editArgument = useCallback((node: DocumentNode) => {
    if (!isDocumentNodeArgumentInlineEditable(node)) {
      return { status: 'unavailable' } as const
    }
    const state = editorStateRef.current
    if (node.sourceRevision !== state.workspace.sourceRevision) {
      return { status: 'stale' } as const
    }
    const repository = sourceRepository()
    if (hasTransientDocumentNodeEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' } as const
    }
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(node.range.filePath)
    const source = file?.text.getText()
    if (
      snapshot.rootPath !== state.workspace.rootPath ||
      snapshot.sourceRevision !== node.sourceRevision ||
      source === undefined ||
      state.workspace.files[node.range.filePath]?.contents !== source ||
      !isExactNodeArgumentSource(node, source)
    ) {
      return { status: 'stale' } as const
    }
    const draft = createDocumentFunctionArgumentDraft({
      state,
      argument: node.argument!,
      ownerRange: node.range,
      anchorBoxes: []
    })
    if (!draft) return { status: 'stale' } as const

    onBeforeOpen()
    setEditorState((current) => {
      if (
        current.workspace.rootPath !== state.workspace.rootPath ||
        current.workspace.sourceRevision !== node.sourceRevision ||
        hasTransientDocumentNodeEditing(current, repository, hasActiveSourceLens)
      ) return current
      const selected = applySelectedRenderedSelectionBoxes(
        applySelectedSourceRange(current, node.range),
        []
      )
      return {
        ...selected,
        mode: selected.mode === 'source' ? 'split' : selected.mode,
        activeEditingSurface: 'document'
      }
    })
    openSourceLensDraft(draft)
    return { status: 'opened' } as const
  }, [
    editorStateRef,
    hasActiveSourceLens,
    onBeforeOpen,
    openSourceLensDraft,
    setEditorState,
    sourceRepository
  ])

  return useMemo(() => ({ editArgument }), [editArgument])
}

export function isDocumentNodeArgumentInlineEditable(node: DocumentNode): boolean {
  const argument = node.argument
  return Boolean(
    node.kind === 'argument' &&
    argument &&
    isSameSourceRange(node.range, argument.range) &&
    isDocumentFunctionArgumentInlineEditable(argument) &&
    sourceRangeContains(node.range, argument.valueRange)
  )
}

function isExactNodeArgumentSource(node: DocumentNode, source: string): boolean {
  const argument = node.argument
  return Boolean(
    argument &&
    isValidSourceRange(node.range, source.length) &&
    isValidSourceRange(argument.valueRange, source.length) &&
    source.slice(node.range.start.offset, node.range.end.offset) === argument.preview &&
    source.slice(
      argument.valueRange.start.offset,
      argument.valueRange.end.offset
    ) === argument.valuePreview
  )
}

function sourceRangeContains(outer: SourceRange, inner: SourceRange): boolean {
  return outer.filePath === inner.filePath &&
    outer.start.offset <= inner.start.offset &&
    inner.end.offset <= outer.end.offset
}

function isValidSourceRange(range: SourceRange, sourceLength: number): boolean {
  return Number.isInteger(range.start.offset) &&
    Number.isInteger(range.end.offset) &&
    range.start.offset >= 0 &&
    range.start.offset <= range.end.offset &&
    range.end.offset <= sourceLength
}
