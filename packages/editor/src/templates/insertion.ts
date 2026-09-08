import type { Dispatch, SetStateAction } from 'react'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { TemplateGalleryApi, TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { planTemplateInsertion } from '@tylina/templates/insertion'
import { applySelectedSourceRange, createSourceRangeForSelection, createWorkspaceProviderInput, type EditorState } from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { readActiveMonacoCommandSelection } from '../source-editor/monaco/active-editor-command'
import { prepareDocumentPasteSource } from '../clipboard/document-paste-plan'
import { captureDocumentContentImportTarget } from '../content-import/source-model'
import { detectSourceLineEnding, normalizeSourceLineEndings } from '@tylina/editor-host/source-line-endings'

export function captureTemplateInsertion(options: {
  repository(): MonacoWorkspaceSourceRepository
  getState(): EditorState
  setState: Dispatch<SetStateAction<EditorState>>
  provider: Pick<TylinaApi['documentIntelligence'], 'prepareSourceEdit' | 'validateWorkspace'>
}) {
  const repository = options.repository()
  const snapshot = repository.getSnapshot()
  const hasDraft = (state: EditorState) => state.sourceLensPreview || state.preamblePreview ||
    state.documentComposition || state.sourceComposition || state.documentNodeDragPreview
  if (hasDraft(options.getState())) return null
  const state = projectWorkspaceSourceSnapshot(options.getState(), snapshot)
  if (repository.hasActiveComposition() || hasDraft(state) || state.activeEditingSurface === 'preamble') return null
  const selection = state.activeEditingSurface === 'source' ? readActiveMonacoCommandSelection() : null
  if (state.activeEditingSurface === 'source' && (!selection || selection.surface !== 'source' || !selection.filePath)) return null
  const target = selection?.filePath ? { surface: 'source' as const, filePath: selection.filePath,
    startOffset: selection.start, endOffset: selection.end, expectedSource: selection.value }
    : captureDocumentContentImportTarget(state)
  if (!target || !snapshot.files.has(target.filePath)) return null
  const current = () => {
    const latest = options.getState()
    if (options.repository() !== repository || repository.getSnapshot().id !== snapshot.id ||
      repository.getSnapshot().mainFilePath !== snapshot.mainFilePath || repository.getSnapshot().revision !== snapshot.revision ||
      repository.hasActiveComposition() || hasDraft(latest) || latest.activeEditingSurface !== state.activeEditingSurface) return false
    if (target.surface === 'document') return latest.selectedSourceRange === state.selectedSourceRange
    const active = readActiveMonacoCommandSelection()
    return active?.surface === 'source' && active.filePath === target.filePath &&
      active.value === target.expectedSource && active.start === target.startOffset && active.end === target.endOffset
  }
  return async (api: TemplateGalleryApi, template: TemplateCatalogPackage, signal: AbortSignal) => {
    const requireCurrent = () => {
      signal.throwIfAborted()
      if (!current()) throw new Error('The insertion position changed. Close and reopen Templates to insert here.')
    }
    requireCurrent()
    if (!api.prepareForInsertion) throw new Error('Template insertion is unavailable')
    const prepared = await api.prepareForInsertion(template, signal)
    requireCurrent()
    const additions = planTemplateInsertion({ prepared, rootPath: snapshot.rootPath, name: template.name,
      occupiedPaths: [...snapshot.files.keys(), ...snapshot.resources.keys(),
        ...state.workspace.filePaths ?? []] })
    const workspace = createWorkspaceProviderInput({ ...state.workspace,
      files: { ...state.workspace.files, ...Object.fromEntries(additions.files.map((file) => [file.path, file])) },
      resources: { ...state.workspace.resources, ...Object.fromEntries(additions.resources.map((resource) => [resource.path, resource])) } })
    const path = createWorkspacePathRelative({ rootPath: snapshot.rootPath, path: additions.entrypoint })!
    const lineEnding = detectSourceLineEnding(target.expectedSource)
    const source = normalizeSourceLineEndings(`\n#include ${JSON.stringify(`/${path}`)}\n`, lineEnding)
    const edit = await prepareDocumentPasteSource({ provider: options.provider, source, target: {
      workspace, filePath: target.filePath, start: target.startOffset, end: target.endOffset,
      expectedSource: target.expectedSource, expectedRevision: snapshot.sourceRevision
    } })
    requireCurrent()
    const text = normalizeSourceLineEndings(edit.source, lineEnding)
    const after = { start: edit.start, end: edit.start + text.length }
    const result = repository.applyWorkspaceTextEdit({ workspaceId: snapshot.id, workspaceRevision: snapshot.revision,
      label: 'Insert Template', code: 'tylina.insert-template',
      createFiles: additions.files.map((file) => ({ filePath: file.path, contents: file.contents })),
      resources: additions.resources,
      files: [{ filePath: target.filePath, fileVersion: snapshot.files.get(target.filePath)!.version,
        edits: [{ start: edit.start, end: edit.end, insert: text }],
        beforeSelections: [{ anchor: target.startOffset, head: target.endOffset }],
        afterSelections: [{ anchor: after.start, head: after.end }] }] })
    if (result.status !== 'applied') throw new Error('The workspace changed before the template could be inserted')
    options.setState((latest) => {
      const projected = projectWorkspaceSourceSnapshot(latest, result.snapshot)
      return target.surface === 'document' ? applySelectedSourceRange(projected, createSourceRangeForSelection({
        source: result.snapshot.files.get(target.filePath)!.text.getText(), mainFilePath: target.filePath, selection: after
      })) : projected
    })
  }
}
