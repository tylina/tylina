import type { SourceCommandKind } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import { createSourceSelectionForRange } from './source-pane'
import type { EditorState } from './types'
import type { SourceRange } from '@tylina/document-intelligence'
import type { DocumentSourceCommands } from './source-repository/document-source-commands'
import type { MonacoWorkspaceSourceRepository } from './source-repository/monaco-workspace-source-repository'
import {
  applySourceCommandPlanToActiveMonacoEditor,
  readActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'

export async function executeSourceCommand({
  api,
  command,
  value,
  state,
  repository,
  documentCommands
}: {
  api: Pick<TylinaApi['documentIntelligence'], 'prepareSourceCommand'> | undefined
  command: SourceCommandKind
  value?: string
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  documentCommands: DocumentSourceCommands
}): Promise<boolean> {
  if (!api || state.sourceComposition || state.documentNodeDragPreview) return false
  const activeMonaco = readActiveMonacoCommandSelection()
  if (
    activeMonaco &&
    (state.sourceLensPreview ||
      state.activeEditingSurface === 'source' ||
      state.activeEditingSurface === 'prefix')
  ) {
    const plan = await api.prepareSourceCommand({
      source: activeMonaco.value,
      startOffset: activeMonaco.start,
      endOffset: activeMonaco.end,
      command,
      ...(value === undefined ? {} : { value })
    })
    return Boolean(plan && applySourceCommandPlanToActiveMonacoEditor({
      surface: activeMonaco.surface,
      expectedValue: activeMonaco.value,
      plan
    }))
  }

  const selectedRange = state.selectedSourceRange
  if (!selectedRange) return false
  const snapshot = repository.getSnapshot()
  const source = snapshot.files.get(selectedRange.filePath)?.text.getText()
  if (source === undefined) return false
  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: selectedRange.filePath,
    selectedSourceRange: selectedRange
  })
  if (!selection) return false
  const plan = await api.prepareSourceCommand({
    source,
    startOffset: selection.start,
    endOffset: selection.end,
    command,
    ...(value === undefined ? {} : { value })
  })
  if (!plan) return false
  return documentCommands.applySourceCommandPlan({
    expectedSource: source,
    expectedSelection: selection,
    plan
  })?.status === 'applied'
}

export async function executeSourceCommandAtRange({
  api,
  command,
  range,
  state,
  repository,
  documentCommands
}: {
  api: Pick<TylinaApi['documentIntelligence'], 'prepareSourceCommand'> | undefined
  command: SourceCommandKind
  range: SourceRange
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  documentCommands: DocumentSourceCommands
}): Promise<boolean> {
  if (
    !api ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.activeEditingSurface !== 'document'
  ) return false
  const snapshot = repository.getSnapshot()
  const source = snapshot.files.get(range.filePath)?.text.getText()
  if (source === undefined || state.workspace.sourceRevision !== snapshot.revision) return false
  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: range.filePath,
    selectedSourceRange: range
  })
  if (!selection) return false
  const plan = await api.prepareSourceCommand({
    source,
    startOffset: selection.start,
    endOffset: selection.end,
    command
  })
  if (!plan) return false
  return documentCommands.applySourceCommandPlanAtCapturedRange({
    filePath: range.filePath,
    expectedSource: source,
    expectedRevision: snapshot.revision,
    plan
  })?.status === 'applied'
}
