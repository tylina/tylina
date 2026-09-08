import { firstChangedFolder } from '../editor/source-repository/workspace-folders'
import type { MutableRefObject, SetStateAction } from 'react'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createInitialLoadingEditorStateFromWorkspace, type EditorState } from '../editor/state'
import type { EditorSourceRuntime, WorkspaceRefreshOptions } from '../editor/source-repository/editor-source-runtime'
import type { WorkspaceSourceEvent, WorkspaceSourceSnapshot } from '../editor/source-repository/types'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import { createPersistedWorkspaceRecord } from './persistence-model'
import { areResourcesEqual } from '../editor/source-repository/workspace-resources'
import type { WorkspaceSourceResource } from '../editor/source-repository/types'

export type WorkspaceSourceProjection = (event: WorkspaceSourceEvent) => boolean

/** Browsing is a projection of the same source repository, never a second editable workspace. */
export function createMainlessSourceOwner(options: {
  runtime: MutableRefObject<EditorSourceRuntime>
  record: MutableRefObject<PersistedWorkspaceRecord | null>
  editorState: MutableRefObject<EditorState>
  renderRecord(record: PersistedWorkspaceRecord | null): void
  setEditorState(state: EditorState): void
  folderPaths(): string[]
}) {
  let historyPath: string | null = null
  const publish = (record: PersistedWorkspaceRecord | null) => {
    options.record.current = record
    options.renderRecord(record)
  }
  const project = (snapshot: WorkspaceSourceSnapshot) => {
    const previous = options.record.current
    if (!previous || snapshot.rootPath !== previous.rootPath) return
    const next = projectBrowsingSourceSnapshot(previous, snapshot)
    if (snapshot.mainFilePath === null) { publish(next); return }
    const state = createInitialLoadingEditorStateFromWorkspace({
      rootPath: next.rootPath, mainFilePath: snapshot.mainFilePath, rootAccess: next.rootAccess,
      diskRevision: next.diskRevision, filePaths: next.filePaths, files: next.files,
      resources: next.resources, folders: next.folders, entryModes: next.entryModes, sourceRevision: snapshot.sourceRevision, renderGeneration: 0
    })
    state.mode = options.editorState.current.mode
    state.activeSourceFilePath = next.activeSourceFilePath ?? snapshot.mainFilePath
    state.documentFileNavigationPolicy = next.documentFileNavigationPolicy ?? state.documentFileNavigationPolicy
    publish(null)
    options.setEditorState(projectWorkspaceSourceSnapshot(state, snapshot))
  }
  return {
    historyTarget: () => {
      const record = options.record.current
      if (!record) return null
      const active = record.activeSourceFilePath
      return options.editorState.current.mode !== 'document' && active && record.files[active] ? active : historyPath
    },
    project(event: WorkspaceSourceEvent): boolean {
      const rootPath = 'snapshot' in event ? event.snapshot.rootPath : event.rootPath
      if (!options.record.current && 'snapshot' in event && event.snapshot.mainFilePath === null &&
        options.editorState.current.workspace.rootPath === rootPath) {
        const state = options.editorState.current
        historyPath = state.workspace.mainFilePath
        options.record.current = createPersistedWorkspaceRecord({ workspace: state.workspace,
          activeSourceFilePath: state.activeSourceFilePath, folders: options.folderPaths(),
          documentFileNavigationPolicy: state.documentFileNavigationPolicy })
      }
      if (!options.record.current || options.record.current.rootPath !== rootPath) return false
      if ('snapshot' in event) {
        historyPath = event.files[0]?.filePath ?? firstChangedResource(
          new Map(Object.entries(options.record.current.resources)), event.snapshot.resources) ?? firstChangedFolder(options.record.current.folders ?? [], event.snapshot.folders) ?? historyPath
        project(event.snapshot)
      }
      return true
    },
    setRecord(update: SetStateAction<PersistedWorkspaceRecord | null>, refresh: WorkspaceRefreshOptions = { history: 'external' }): void {
      const previous = options.record.current
      const next = typeof update === 'function' ? update(previous) : update
      if (!next) { publish(null); return }
      const before = options.runtime.current.repository.getSnapshot()
      const previousHistoryPath = historyPath
      if (before.rootPath !== next.rootPath) historyPath = null
      else if (refresh.history === 'external') {
        const affected = [...new Set([...before.files.keys(), ...Object.keys(next.files)])]
          .find((path) => before.files.get(path)?.text.getText() !== next.files[path]?.contents)
        historyPath = before.mainFilePath ?? next.mainFilePath ?? affected ??
          firstChangedResource(before.resources, new Map(Object.entries(next.resources))) ??
          firstChangedFolder(before.folders, next.folders ?? before.folders) ?? historyPath
      }
      historyPath ??= next.activeSourceFilePath ?? Object.keys(next.files)[0] ?? null
      options.record.current = next
      try {
        const repository = options.runtime.current.syncWorkspace({ ...next,
          sourceRevision: before.sourceRevision, renderGeneration: 0 }, refresh)
        project(repository.getSnapshot())
      } catch (error) {
        options.record.current = previous
        historyPath = previousHistoryPath
        throw error
      }
    }
  }
}

function firstChangedResource(before: ReadonlyMap<string, WorkspaceSourceResource>, after: ReadonlyMap<string, WorkspaceSourceResource>): string | undefined {
  return [...new Set([...before.keys(), ...after.keys()])].find((path) => {
    const previous = before.get(path), next = after.get(path)
    return !previous || !next || !areResourcesEqual(previous, next)
  })
}

export function projectBrowsingSourceSnapshot(record: PersistedWorkspaceRecord, snapshot: WorkspaceSourceSnapshot): PersistedWorkspaceRecord {
  const files = Object.fromEntries([...snapshot.files].map(([path, file]) => [path, { path, contents: file.text.getText() }]))
  const resources = Object.fromEntries(snapshot.resources)
  const previouslyLoaded = new Set([...Object.keys(record.files), ...Object.keys(record.resources)])
  const filePaths = [...new Set([...(record.filePaths ?? []).filter((path) =>
    !previouslyLoaded.has(path) || snapshot.files.has(path) || snapshot.resources.has(path)),
  ...snapshot.files.keys(), ...snapshot.resources.keys()])]
  return { ...record, mainFilePath: snapshot.mainFilePath, files, resources, filePaths, folders: [...snapshot.folders], entryModes: { ...snapshot.entryModes },
    activeSourceFilePath: record.activeSourceFilePath && snapshot.files.has(record.activeSourceFilePath)
      ? record.activeSourceFilePath : snapshot.mainFilePath }
}
