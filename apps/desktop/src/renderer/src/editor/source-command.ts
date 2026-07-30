import type { SourceCommandKind } from '@tylina/document-intelligence'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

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
import { createTabIndentPlan } from '../source-editor/monaco/tab-indent-plan'

const documentSourceCommandQueues =
  new WeakMap<MonacoWorkspaceSourceRepository, Promise<void>>()

export interface SourceCommandFallback {
  kind: 'tab'
  indent: boolean
}

export async function executeSourceCommand({
  api,
  command,
  fallback,
  value,
  state,
  repository,
  documentCommands
}: {
  api: Pick<TylinaApi['documentIntelligence'], 'prepareSourceCommand'> | undefined
  command: SourceCommandKind
  fallback?: SourceCommandFallback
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
    const request = {
      source: activeMonaco.value,
      startOffset: activeMonaco.start,
      endOffset: activeMonaco.end,
      command,
      ...(value === undefined ? {} : { value })
    }
    const plan = await api.prepareSourceCommand(request)
    return Boolean(plan && applySourceCommandPlanToActiveMonacoEditor({
      surface: activeMonaco.surface,
      expectedValue: activeMonaco.value,
      plan
    }))
  }

  return executeTrackedDocumentSourceCommand({
    api,
    command,
    fallback,
    value,
    state,
    repository,
    documentCommands
  })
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

async function executeTrackedDocumentSourceCommand({
  api,
  command,
  fallback,
  value,
  state,
  repository,
  documentCommands
}: {
  api: Pick<TylinaApi['documentIntelligence'], 'prepareSourceCommand'>
  command: SourceCommandKind
  fallback?: SourceCommandFallback
  value?: string
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  documentCommands: DocumentSourceCommands
}): Promise<boolean> {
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

  const model = repository.getModel(selectedRange.filePath)
  const decorationId = model.deltaDecorations([], [{
    range: monaco.Range.fromPositions(
      model.getPositionAt(selection.start),
      model.getPositionAt(selection.end)
    ),
    options: {
      stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
    }
  }])[0]
  const previous = documentSourceCommandQueues.get(repository) ?? Promise.resolve()
  const execution = previous.then(async () => {
    while (!model.isDisposed()) {
      const range = model.getDecorationRange(decorationId)
      if (!range) return false
      const requestSource = model.getValue()
      const startOffset = model.getOffsetAt(range.getStartPosition())
      const endOffset = model.getOffsetAt(range.getEndPosition())
      const request = {
        source: requestSource,
        startOffset,
        endOffset,
        command,
        ...(value === undefined ? {} : { value })
      }
      let plan = await api.prepareSourceCommand(request).catch(() => null)
      if (!plan && fallback?.kind === 'tab') {
        plan = createTabIndentPlan(model, startOffset, endOffset, fallback.indent)
      }
      const currentRange = model.getDecorationRange(decorationId)
      if (!currentRange || model.isDisposed()) return false
      if (
        model.getValue() !== requestSource ||
        model.getOffsetAt(currentRange.getStartPosition()) !== startOffset ||
        model.getOffsetAt(currentRange.getEndPosition()) !== endOffset
      ) {
        continue
      }
      if (!plan) return false
      return documentCommands.applySourceCommandPlanPreservingSelection({
        expectedSource: requestSource,
        plan
      })?.status === 'applied'
    }
    return false
  })
  const tail = execution.then(() => undefined, () => undefined)
  documentSourceCommandQueues.set(repository, tail)

  try {
    return await execution
  } finally {
    if (!model.isDisposed()) model.deltaDecorations([decorationId], [])
    if (documentSourceCommandQueues.get(repository) === tail) {
      documentSourceCommandQueues.delete(repository)
    }
  }
}
