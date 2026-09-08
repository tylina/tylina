import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { detectSourceLineEnding, normalizeSourceFileLineEndings } from '@tylina/editor-host/source-line-endings'
import type { MonacoAtomicModelEdit, MonacoUndoAdapter } from './monaco-undo-adapter'
import { requireMonacoTextModel } from './monaco-text-model'
import type { WorkspaceSourceRepository } from './workspace-source-repository'
import type { WorkspaceSourceBaseline, WorkspaceSourceResource } from './types'
import { areResourcesEqual } from './workspace-resources'

/** An admitted host snapshot is one canonical WorkspaceEdit, preserving all earlier model history. */
export function applyExternalWorkspaceEdit(
  repository: WorkspaceSourceRepository, undo: MonacoUndoAdapter, baseline: WorkspaceSourceBaseline
): void {
  const before = repository.getSnapshot()
  if (baseline.mainFilePath !== null && baseline.files[baseline.mainFilePath] === undefined) throw new Error('The external workspace main file is missing')
  for (const path of [...Object.keys(baseline.files), ...Object.keys(baseline.resources ?? {})]) {
    if (!createWorkspacePathRelative({ rootPath: before.rootPath, path })) throw new Error('External workspace path escapes its root')
    if (baseline.files[path] !== undefined && baseline.resources?.[path]) throw new Error('External text conflicts with a resource')
  }
  const created = Object.entries(baseline.files).filter(([path]) => !before.files.has(path))
    .map(([filePath, contents]) => ({ filePath, contents }))
  const deleted = [...before.files.keys()].filter((path) => baseline.files[path] === undefined)
  const changedText = [...before.files].flatMap(([path, file]) => {
    const incoming = baseline.files[path]
    const previous = file.text.getText()
    if (incoming === undefined || incoming === previous) return []
    const contents = normalizeSourceFileLineEndings(incoming)
    return contents === previous ? [] : [{ path, file, contents }]
  })
  const discoveredResources = new Map<string, WorkspaceSourceResource>()
  const beforeResources = new Map<string, WorkspaceSourceResource | null>()
  const afterResources = new Map<string, WorkspaceSourceResource | null>()
  for (const path of new Set([...before.resources.keys(), ...Object.keys(baseline.resources ?? {})])) {
    const previous = before.resources.get(path), next = baseline.resources?.[path]
    if (previous && next && areResourcesEqual(previous, next)) continue
    // Discovery of an unread file is knowledge, not an authored resource creation. It has no
    // original bytes to restore and must not hide the preceding edit behind a metadata-only Undo.
    if (!previous && next && next.contentsBase64 === undefined) {
      discoveredResources.set(path, Object.freeze({ ...next, path }))
      continue
    }
    beforeResources.set(path, previous ?? null)
    afterResources.set(path, next ? Object.freeze({ ...next, path }) : null)
  }
  const changesFiles = created.length > 0 || deleted.length > 0 || baseline.mainFilePath !== before.mainFilePath
  if (!changesFiles && changedText.length === 0 && afterResources.size === 0) {
    if (discoveredResources.size) repository.runWorkspaceMutation('workspace', () => repository.stageResourceChanges(discoveredResources))
    return
  }

  repository.runWorkspaceMutation('workspace', () => {
    // The transaction remains unpublished while a path changes between bytes and editable text.
    repository.stageResourceChanges(new Map([...discoveredResources, ...afterResources]))
    const prepared = changesFiles ? repository.prepareTextFileLifecycle({ createFiles: created,
      deleteFilePaths: deleted, nextMainFilePath: baseline.mainFilePath }) : null
    try {
      const models: MonacoAtomicModelEdit[] = changedText.map(({ path, file, contents }) => ({
        model: requireMonacoTextModel(repository.getModel(path)),
        edits: [{ start: 0, end: file.text.getText().length, insert: contents }],
        eol: detectSourceLineEnding(contents)
      }))
      const included = new Set(models.map(({ model }) => model.uri.toString()))
      const addHistory = (model: MonacoAtomicModelEdit['model']) => {
        if (!included.has(model.uri.toString())) { included.add(model.uri.toString()); models.push({ model, edits: [], historyOnly: true }) }
      }
      for (const model of prepared?.historyModels ?? []) addHistory(requireMonacoTextModel(model))
      if (before.mainFilePath !== null) addHistory(requireMonacoTextModel(repository.getModel(before.mainFilePath)))
      if (baseline.mainFilePath !== null) addHistory(requireMonacoTextModel(repository.getModel(baseline.mainFilePath)))
      const result = undo.applyAtomicTextEdit({ label: 'Apply external workspace changes', code: 'tylina.externalWorkspaceEdit', models,
        lifecycle: {
          preflight(direction) {
            const fileConflict = prepared?.lifecycle.preflight(direction)
            if (fileConflict) return fileConflict
            const expected = direction === 'undo' ? afterResources : beforeResources
            const current = repository.getSnapshot().resources
            for (const [path, resource] of expected) {
              const actual = current.get(path)
              if (resource ? !actual || !areResourcesEqual(resource, actual) : actual !== undefined) {
                return `Workspace ${direction} resource changed: ${path}`
              }
            }
            return null
          },
          undo() { prepared?.lifecycle.undo(); repository.stageResourceChanges(beforeResources) },
          redo() { prepared?.lifecycle.redo(); repository.stageResourceChanges(afterResources) }
        }
      })
      if (result.status !== 'applied') throw new Error(result.status === 'invalid' ? result.reason : 'External workspace changes produced no history action')
      prepared?.commit()
    } catch (error) { prepared?.rollback(); throw error }
  })
}
