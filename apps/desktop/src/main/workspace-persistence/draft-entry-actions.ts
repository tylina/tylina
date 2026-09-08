import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi, WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathBasename, createWorkspacePathChild, createWorkspacePathParent,
  createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createDraftDirectoryPath, createDraftIdFromRootPath, createDraftStoragePath, createPersistedDraftFile,
  readPersistedDraftWorkspace, writePersistedDraftFileIfCurrent } from './drafts'
import { parsePersistedDraftMetadata } from './normalization'
import { isSafeWorkspaceEntryName } from './path-boundary'

type Operations = Pick<WorkspacePersistenceApi, 'createWorkspaceEntry' | 'renameWorkspaceEntry' |
  'moveWorkspaceEntry' | 'deleteWorkspaceEntry'>
type Request = { rootPath: string; currentMainFilePath: string | null }

/** Drafts keep virtual identities. Mutations use their normal, conflict-checked content writer. */
export function createDraftEntryActions({ draftsDirPath, onSaved }: {
  draftsDirPath: string
  onSaved(workspace: PersistedWorkspaceRecord): void
}): Operations {
  const run = async (request: Request, edit: (workspace: PersistedWorkspaceRecord) =>
    { workspace: PersistedWorkspaceRecord; pathMove?: WorkspacePathMove } | null) => {
    const dirPath = createDraftDirectoryPath(draftsDirPath, createDraftIdFromRootPath(request.rootPath))
    const before = await readPersistedDraftWorkspace(dirPath)
    if (!before || before.rootPath !== request.rootPath || before.mainFilePath !== request.currentMainFilePath) return null
    const metadata = parsePersistedDraftMetadata(await readFile(join(dirPath, 'metadata.json'), 'utf8'))
    const result = edit(before)
    if (!result) return null
    // A case-insensitive or aliased destination must not be rewritten then removed under its old name.
    for (const path of [...Object.keys(result.workspace.files), ...Object.keys(result.workspace.resources), ...(result.workspace.folders ?? [])]) {
      if (entryExists(before, path)) continue
      const storagePath = createDraftStoragePath({ dirPath, rootPath: request.rootPath, virtualPath: path })
      if (!storagePath) return null
      const existing = await lstat(storagePath).catch(error => {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return null
        throw error
      })
      if (existing) return null
    }
    const draft = createPersistedDraftFile({ workspace: result.workspace, draftsDirPath,
      session: { updatedAt: Date.now(), recentEntries: [{ kind: 'untitled', rootPath: before.rootPath,
        mainFilePath: result.workspace.mainFilePath, label: metadata.label, updatedAt: metadata.updatedAt }] } })
    const saved = await writePersistedDraftFileIfCurrent({ draft, workspace: result.workspace, baseline: before })
    if (saved.status === 'conflict') throw new Error('The Draft changed while preparing this file operation')
    const workspace = await readPersistedDraftWorkspace(dirPath)
    if (!workspace) throw new Error('The updated Draft could not be read back')
    onSaved(workspace)
    return { workspace, pathMove: result.pathMove }
  }
  const move = async (request: Request & { path: string }, parent: string, name: string) => {
    const result = await run(request, workspace => {
      const target = child(workspace, parent, name)
      if (!target || !entryExists(workspace, request.path) || request.path === workspace.rootPath ||
        entryExists(workspace, target) || createWorkspacePathRelative({ rootPath: request.path, path: parent }) !== null) return null
      const map = (path: string): string => {
        const suffix = createWorkspacePathRelative({ rootPath: request.path, path })
        return suffix === null ? path : suffix ? createWorkspacePathChild({ rootPath: target, relativePath: suffix }) : target
      }
      return { workspace: { ...workspace,
        mainFilePath: workspace.mainFilePath ? map(workspace.mainFilePath) : null,
        activeSourceFilePath: workspace.activeSourceFilePath ? map(workspace.activeSourceFilePath) : null,
        files: Object.fromEntries(Object.values(workspace.files).map(file => [map(file.path), { ...file, path: map(file.path) }])),
        resources: Object.fromEntries(Object.values(workspace.resources).map(file => [map(file.path), { ...file, path: map(file.path) }])),
        folders: workspace.folders?.map(map), filePaths: workspace.filePaths?.map(map)
      }, pathMove: { fromPath: request.path, toPath: target } }
    })
    return result?.pathMove ? { workspace: result.workspace, pathMove: result.pathMove } : null
  }
  return {
    async createWorkspaceEntry(request) {
      const result = await run(request, workspace => {
        const path = child(workspace, request.parentPath, request.name)
        if (!path || entryExists(workspace, path)) return null
        return { workspace: request.kind === 'folder'
          ? { ...workspace, folders: [...(workspace.folders ?? []), path] }
          : { ...workspace, files: { ...workspace.files, [path]: { path, contents: '' } } } }
      })
      return result?.workspace ?? null
    },
    renameWorkspaceEntry: request => move(request, createWorkspacePathParent(request.path), request.name),
    moveWorkspaceEntry: request => move(request, request.targetParentPath, createWorkspacePathBasename(request.path)),
    async deleteWorkspaceEntry(request) {
      const result = await run(request, workspace => {
        if (request.path === workspace.rootPath || !entryExists(workspace, request.path)) return null
        const keep = (path: string) => createWorkspacePathRelative({ rootPath: request.path, path }) === null
        const mainFilePath = workspace.mainFilePath && keep(workspace.mainFilePath) ? workspace.mainFilePath : null
        return { workspace: { ...workspace, mainFilePath,
          activeSourceFilePath: workspace.activeSourceFilePath && keep(workspace.activeSourceFilePath)
            ? workspace.activeSourceFilePath : mainFilePath,
          files: Object.fromEntries(Object.entries(workspace.files).filter(([path]) => keep(path))),
          resources: Object.fromEntries(Object.entries(workspace.resources).filter(([path]) => keep(path))),
          folders: workspace.folders?.filter(keep), filePaths: workspace.filePaths?.filter(keep)
        } }
      })
      return result?.workspace ?? null
    }
  }
}

function entryExists(workspace: PersistedWorkspaceRecord, path: string): boolean {
  return Boolean(workspace.files[path] || workspace.resources[path] || workspace.folders?.includes(path))
}

function child(workspace: PersistedWorkspaceRecord, parent: string, name: string): string | null {
  if (!isSafeWorkspaceEntryName(name) || (parent !== workspace.rootPath && !workspace.folders?.includes(parent))) return null
  const path = createWorkspacePathChild({ rootPath: parent, relativePath: name })
  return createWorkspacePathRelative({ rootPath: workspace.rootPath, path }) !== null &&
    path !== createWorkspacePathChild({ rootPath: workspace.rootPath, relativePath: 'metadata.json' }) ? path : null
}
