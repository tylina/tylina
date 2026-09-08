import type { Dispatch, SetStateAction } from 'react'
import type { SourceCommandPlan } from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import { validateDocumentSourceCommandCandidate } from '../editor/source-repository/document-source-candidate'
import { applySourceCommandEdits, transformSelectionForSourceCommand } from '../editor/source-repository/document-source-command-plan'
import { detectSourceLineEnding, normalizeSourceLineEndings } from '@tylina/editor-host/source-line-endings'
import { normalizeWorkspaceTextEdits } from '../editor/source-repository/workspace-text-edits'
import { applySelectedSourceRange, createSourceRangeForSelection, type EditorState } from '../editor/state'
import { createSourceEditorDocument, lspPositionToSourceOffset, sourceOffsetToLspPosition } from './model'
import type { SourceEditorLanguageServiceSession } from './language-service/session'

export interface DocumentFormattingOptions {
  repository(): MonacoWorkspaceSourceRepository
  getState(): EditorState
  setState: Dispatch<SetStateAction<EditorState>>
  session: SourceEditorLanguageServiceSession
  provider: Pick<TylinaApi['documentIntelligence'], 'validateWorkspace'>
  refinePlan(filePath: string, plan: SourceCommandPlan): Promise<SourceCommandPlan | null>
  isCurrent(): boolean
}

/** A formatter response is one versioned transaction, validated before touching source. */
export async function formatDocumentSource(options: DocumentFormattingOptions): Promise<boolean> {
  const repository = options.repository()
  const snapshot = repository.getSnapshot()
  if (snapshot.mainFilePath === null) return false
  const state = options.getState()
  const range = state.selectedSourceRange
  const filePath = range?.filePath ?? snapshot.mainFilePath
  const file = snapshot.files.get(filePath)
  if (!file) return false
  const current = () => {
    const latest = options.getState()
    return options.isCurrent() && options.repository() === repository &&
      repository.getSnapshot().id === snapshot.id && repository.getSnapshot().revision === snapshot.revision &&
      !repository.hasActiveComposition() && latest.activeEditingSurface === 'document' &&
      latest.selectedSourceRange === range && !latest.sourceLensPreview && !latest.preamblePreview &&
      !latest.sourceComposition && !latest.documentComposition && !latest.documentNodeDragPreview
  }
  if (!current()) return false
  const workspace = projectWorkspaceSourceSnapshot(state, snapshot).workspace
  const document = createSourceEditorDocument({ workspace, filePath })
  await options.session.syncDocument({ workspace, document })
  if (!current() || !await options.session.whenDocumentReady(document)) return false
  const response = await options.session.client.requestFormatting({ document, options: { tabSize: 2, insertSpaces: true } })
  if (!current()) return false
  const originalPlan = createDocumentFormattingPlan(document.text, response)
  if (!originalPlan.edits.length) return false
  const plan = await options.refinePlan(filePath, originalPlan)
  if (!plan || !current()) return false
  if (applySourceCommandEdits(document.text, plan) !== applySourceCommandEdits(document.text, originalPlan)) {
    throw new Error('Refined formatting edits changed the formatter output')
  }
  const before = range ? { start: range.start.offset, end: range.end.offset } : null
  const after = before ? transformSelectionForSourceCommand(before, plan) : null
  if (after) { plan.selectionStartOffset = after.start; plan.selectionEndOffset = after.end }
  const candidate = await validateDocumentSourceCommandCandidate({ provider: options.provider,
    workspace, filePath, expectedSource: document.text, plan })
  if (!candidate || !current()) return false
  const result = repository.applyWorkspaceTextEdit({
    workspaceId: snapshot.id, workspaceRevision: snapshot.revision, label: 'Format Document', code: 'tylina.format-document',
    files: [{ filePath, fileVersion: file.version,
      edits: plan.edits.map((edit) => ({ start: edit.startOffset, end: edit.endOffset, insert: edit.replacement })),
      beforeSelections: before ? [{ anchor: before.start, head: before.end }] : null,
      afterSelections: after ? [{ anchor: after.start, head: after.end }] : null }]
  })
  if (result.status !== 'applied') return false
  options.setState((latest) => {
    const projected = projectWorkspaceSourceSnapshot(latest, result.snapshot)
    return after ? applySelectedSourceRange(projected, createSourceRangeForSelection({
      source: candidate.source, mainFilePath: filePath, selection: after
    })) : projected
  })
  return true
}

/** Validate every LSP edit; an invalid range must not become a partial or clamped edit. */
export function createDocumentFormattingPlan(source: string, response: unknown): SourceCommandPlan {
  if (response === null) return { edits: [], selectionStartOffset: 0, selectionEndOffset: 0 }
  if (!Array.isArray(response)) throw new Error('Invalid formatter response')
  const offset = (value: unknown) => {
    const position = value as { line?: unknown; character?: unknown } | null
    if (!position || typeof position.line !== 'number' || typeof position.character !== 'number' ||
      !Number.isSafeInteger(position.line) || !Number.isSafeInteger(position.character) || position.line < 0 || position.character < 0) {
      throw new Error('Invalid formatter position')
    }
    const result = lspPositionToSourceOffset(source, { line: position.line, character: position.character })
    const actual = sourceOffsetToLspPosition(source, result)
    if (actual.line !== position.line || actual.character !== position.character) throw new Error('Formatter position is outside the source')
    return result
  }
  const edits = response.map((item) => {
    if (!item || typeof item !== 'object' || typeof item.newText !== 'string' || !item.range) throw new Error('Invalid formatter edit')
    return { start: offset(item.range.start), end: offset(item.range.end), insert: normalizeSourceLineEndings(item.newText, detectSourceLineEnding(source)) }
  })
  const normalized = normalizeWorkspaceTextEdits(edits, source.length)
  if ('reason' in normalized) throw new Error(normalized.reason)
  return { edits: normalized.edits.map((edit) => ({ startOffset: edit.start, endOffset: edit.end, replacement: edit.insert })),
    selectionStartOffset: 0, selectionEndOffset: 0 }
}
