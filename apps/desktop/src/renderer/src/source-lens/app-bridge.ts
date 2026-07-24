import type { SourceRange } from '@tylina/document-intelligence'
import type { EditorState } from '../editor/state'
import { readWorkspaceMainSource } from '../editor/workspace-source'
import { createSourceEditorDocument } from '../source-editor/model'
import {
  createCodeTriggerSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  type SourceLensDraft
} from './model'
import {
  createSourceLensLanguageContext,
  type SourceLensLanguageContext
} from './language-context'

export function createSourceLensLanguageContextForDraft({
  state,
  draft
}: {
  state: EditorState
  draft: SourceLensDraft | null
}): SourceLensLanguageContext | null {
  if (
    !draft ||
    draft.presentation === 'inline-function-argument' ||
    !state.workspace.files[draft.range.filePath]
  ) {
    return null
  }

  const document = createSourceEditorDocument({
    workspace: state.workspace,
    filePath: draft.range.filePath
  })

  return createSourceLensLanguageContext({
    sessionId: requireActiveSourceLensSessionId(draft),
    document,
    replaceRange: {
      start: draft.range.start.offset,
      end: draft.range.end.offset
    },
    value: draft.value,
    replacementPrefix: draft.replacementPrefix,
    replacementSuffix: `${draft.replacementSuffix ?? ''}${draft.sourceEditPlan?.trailingSeparator ?? ''}` || undefined,
    selection: draft.initialSelection ?? { start: 0, end: 0 },
    version: state.workspace.sourceRevision + 2 + (draft.languageVersion ?? 0)
  })
}

function requireActiveSourceLensSessionId(draft: SourceLensDraft): number {
  if (draft.sessionId === undefined) {
    throw new Error('Active source lens draft has no session identity')
  }
  return draft.sessionId
}

export function createLanguageVersionedSourceLensDraft(
  draft: SourceLensDraft,
  sessionId: number
): SourceLensDraft {
  return {
    ...draft,
    sessionId,
    languageVersion: 1
  }
}

export type PendingAnchoredSourceLensTriggerKey = '$' | '#' | '@'

export function isPendingAnchoredSourceLensTriggerKey(
  key: string
): key is PendingAnchoredSourceLensTriggerKey {
  return key === '$' || key === '#' || key === '@'
}

export function createSourceLensTriggerDraftForKey(
  state: EditorState,
  key: PendingAnchoredSourceLensTriggerKey,
  options: { range?: SourceRange } = {}
): SourceLensDraft | null {
  switch (key) {
    case '$':
      return createInlineMathTriggerSourceLensDraft(state, options)
    case '#':
      return createCodeTriggerSourceLensDraft(state, options)
    case '@':
      return createReferenceTriggerSourceLensDraft(state, options)
  }
}

export interface PendingAnchoredSourceLensTrigger {
  key: PendingAnchoredSourceLensTriggerKey
  range: SourceRange
  sourceRevision: number
}

export function isSameSourceRange(
  left: EditorState['selectedSourceRange'],
  right: NonNullable<EditorState['selectedSourceRange']>
): boolean {
  return (
    left?.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
  )
}

export function createEmptyDocumentStartSourceRange(
  state: EditorState
): SourceRange | null {
  if (readWorkspaceMainSource(state.workspace).length > 0) {
    return null
  }

  const path = state.workspace.mainFilePath
  return {
    filePath: path,
    start: { path, offset: 0, line: 0, column: 0 },
    end: { path, offset: 0, line: 0, column: 0 }
  }
}
