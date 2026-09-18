import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { MutableRefObject } from 'react'
import type { WorkspaceEntryOwner } from './directory-entry-actions'
import { remapEditorWorkspacePaths } from './path-move'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { encodeBase64 } from '@tylina/editor-host/base64'
import type { EditorState } from '../editor/state'
import type { WorkspaceRefreshOptions } from '../editor/source-repository/editor-source-runtime'
import { createPersistedWorkspaceRecord } from './persistence-model'
import { applyWorkspaceFolderRefreshToEditorState } from './workspace-folder-refresh'

export interface EditorFileOwnerOptions {
  api: WorkspacePersistenceApi
  editorStateRef: MutableRefObject<EditorState>
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  folderPathsRef: MutableRefObject<string[]>
  identity(): unknown
  setFolderPaths(paths: string[]): void
  setBrowsingWorkspace(record: PersistedWorkspaceRecord, options?: WorkspaceRefreshOptions): void
  canEditBrowsingWorkspace?(): boolean
  replaceEditorState(state: EditorState, options?: WorkspaceRefreshOptions): void
  applyExternalRefresh(current: EditorState, next: EditorState, paths: readonly string[]): void
  persist(): Promise<boolean>
}

/** The workspace session owns canonical state, disk baselines and History; Agent commands only invoke it. */
export function createEditorFileOwner(options: EditorFileOwnerOptions): WorkspaceEntryOwner {
  const { api, editorStateRef, browsingWorkspaceRef, diskWorkspaceRef, folderPathsRef } = options
  const snapshot = () => {
    const state = editorStateRef.current
    return browsingWorkspaceRef.current ?? createPersistedWorkspaceRecord({ workspace: state.workspace,
      activeSourceFilePath: state.activeSourceFilePath, documentFileNavigationPolicy: state.documentFileNavigationPolicy,
      folders: folderPathsRef.current })
  }
  const canEdit = () => {
    const state = editorStateRef.current
    if (browsingWorkspaceRef.current) return options.canEditBrowsingWorkspace?.() ?? false
    return !(state.sourceComposition || state.documentComposition ||
      state.sourceLensPreview || state.preamblePreview || state.documentNodeDragPreview || state.documentInlineMarkupProjection)
  }
  const hasEntry = (record: PersistedWorkspaceRecord, path: string) => Boolean(record.files[path] || record.resources[path] || record.filePaths?.includes(path) || record.folders?.includes(path))
  return {
    identity: options.identity,
    sourceRevision: () => editorStateRef.current.workspace.sourceRevision,
    snapshot,
    canEdit,
    persist: options.persist,
    applyEntrySnapshot(next, move) {
      if (!canEdit() || next.rootPath !== snapshot().rootPath) throw new Error('The workspace cannot accept this folder change')
      if (browsingWorkspaceRef.current || next.mainFilePath === null) {
        options.setBrowsingWorkspace(next, { history: 'external' })
      } else {
        const state = editorStateRef.current
        const remapped = move ? remapEditorWorkspacePaths(state, move) : state
        options.replaceEditorState(applyWorkspaceFolderRefreshToEditorState(remapped, next), { history: 'external' })
      }
      folderPathsRef.current = next.folders ?? []; options.setFolderPaths(folderPathsRef.current)
    },
    async materialize(path, signal) {
      signal?.throwIfAborted()
      const before = snapshot(), identity = options.identity()
      const baseline = diskWorkspaceRef.current
      // A canonical deletion wins over a still-existing disk file awaiting persistence.
      if (!hasEntry(before, path) && baseline?.rootPath === before.rootPath && hasEntry(baseline, path)) return
      if (!api.readWorkspaceFile) throw new Error('This host cannot read unloaded workspace files')
      const file = await api.readWorkspaceFile({ rootPath: before.rootPath, path }, signal)
      signal?.throwIfAborted()
      const current = snapshot()
      if (options.identity() !== identity || current.rootPath !== before.rootPath) throw new Error('The Agent workspace is no longer open')
      if (!file || current.files[path] || current.resources[path]?.contentsBase64 !== undefined) return
      if (hasEntry(before, path) && !hasEntry(current, path)) return
      const text = decodeEditableUtf8Text(file.bytes, path)
      const files = { ...current.files }, resources = { ...current.resources }
      if (text !== null) { files[path] = { path, contents: text }; delete resources[path] }
      else resources[path] = { path, kind: current.resources[path]?.kind ?? 'other', contentsBase64: encodeBase64(file.bytes) }
      const next = { ...current, files, resources,
        entryModes: { ...current.entryModes, ...(file.mode === undefined ? {} : { [path]: requireWorkspaceEntryMode(file.mode) }) },
        filePaths: [...new Set([...(current.filePaths ?? []), path])] }
      if (browsingWorkspaceRef.current) {
        options.setBrowsingWorkspace(next, { history: 'admission' })
      } else {
        if (!canEdit()) throw new Error('Finish the current composition or source draft before loading another file')
        const state = editorStateRef.current
        options.replaceEditorState(applyWorkspaceFolderRefreshToEditorState(state, next), { history: 'admission' })
      }
      // Only admitted original bytes become a comparison baseline. A rejection must not advance it.
      const disk = diskWorkspaceRef.current
      if (disk?.rootPath === current.rootPath) {
        const baselineFiles = { ...disk.files }, baselineResources = { ...disk.resources }
        if (text === null) { baselineResources[path] = resources[path]; delete baselineFiles[path] }
        else { baselineFiles[path] = files[path]; delete baselineResources[path] }
        diskWorkspaceRef.current = { ...disk,
          files: baselineFiles, resources: baselineResources,
          entryModes: { ...disk.entryModes, ...(next.entryModes[path] === undefined ? {} : { [path]: next.entryModes[path] }) },
          filePaths: [...new Set([...(disk.filePaths ?? []), path])] }
      }
    },
    discoverDirectory: api.readWorkspaceDirectoryEntries ? async (path, signal) => {
      signal?.throwIfAborted()
      const before = snapshot(), identity = options.identity()
      const entries = await api.readWorkspaceDirectoryEntries!({ rootPath: before.rootPath, path }, signal)
      signal?.throwIfAborted()
      const current = snapshot(), baseline = diskWorkspaceRef.current
      if (options.identity() !== identity || current.rootPath !== before.rootPath) throw new Error('The Agent workspace is no longer open')
      // A late child listing cannot recreate a parent removed while the host was reading it.
      if (before.folders?.includes(path) && !current.folders?.includes(path)) return
      const filePaths = new Set(current.filePaths ?? Object.keys(current.files)), folders = new Set(current.folders ?? [])
      const discoveredFolders: string[] = [], entryModes = { ...current.entryModes }
      for (const entry of entries) {
        const child = createWorkspacePathChild({ rootPath: path, relativePath: entry.name })
        if (!hasEntry(current, child) && (hasEntry(before, child) ||
          (baseline?.rootPath === current.rootPath && hasEntry(baseline, child)))) continue
        if (entry.mode !== undefined) entryModes[child] = requireWorkspaceEntryMode(entry.mode)
        if (entry.kind === 'directory') {
          if (!folders.has(child)) discoveredFolders.push(child)
          folders.add(child)
        }
        else {
          filePaths.add(child)
        }
      }
      const next = { ...current, entryModes, filePaths: [...filePaths], folders: [...folders] }
      if (browsingWorkspaceRef.current) {
        options.setBrowsingWorkspace(next, { history: 'admission' })
      } else {
        if (!canEdit()) throw new Error('Finish the current composition or source draft before loading a directory')
        options.replaceEditorState(applyWorkspaceFolderRefreshToEditorState(editorStateRef.current, next), { history: 'admission' })
      }
      if (baseline?.rootPath === current.rootPath) {
        diskWorkspaceRef.current = { ...baseline, entryModes: { ...baseline.entryModes, ...entryModes }, folders: [...new Set([...(baseline.folders ?? []), ...discoveredFolders])] }
      }
      folderPathsRef.current = next.folders; options.setFolderPaths(next.folders)
    } : undefined,
    commit(changes) {
      if (!canEdit()) throw new Error('Finish the current composition or source draft before changing files')
      const current = snapshot(), state = editorStateRef.current
      const files = { ...current.files }, resources = { ...current.resources }
      const filePaths = new Set(current.filePaths ?? [...Object.keys(files), ...Object.keys(resources)])
      for (const change of changes) {
        delete files[change.path]; delete resources[change.path]; filePaths.delete(change.path)
        if (change.resource) {
          resources[change.path] = change.resource
          filePaths.add(change.path)
        } else if (change.contents !== null) {
          files[change.path] = { path: change.path, contents: change.contents }
          filePaths.add(change.path)
        }
      }
      const mainFilePath = current.mainFilePath && files[current.mainFilePath] ? current.mainFilePath : null
      const next = { ...current, mainFilePath, files, resources, filePaths: [...filePaths] }
      if (browsingWorkspaceRef.current || mainFilePath === null) {
        options.setBrowsingWorkspace(next, { history: 'external' })
        return
      }
      const refreshed = applyWorkspaceFolderRefreshToEditorState(state, next)
      options.applyExternalRefresh(state, refreshed, changes.map(({ path }) => path))
    }
  }
}
