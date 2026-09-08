import { copyWorkspaceEntryModes } from '@tylina/editor-host/workspace-entry-modes'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import {
  createWorkspacePathChild, createWorkspacePathRelative, createWorkspacePathParent
} from '@tylina/editor-host/workspace-path'

export function requireWorkspacePath(workspace: PersistedWorkspaceRecord, path: string): string {
  const relative = createWorkspacePathRelative({ rootPath: workspace.rootPath, path })
  if (relative === null) throw new Error('The file is outside this workspace')
  return relative
}

export function childPath(workspace: PersistedWorkspaceRecord, parent: string, name: string): string {
  requireWorkspacePath(workspace, parent)
  const path = createWorkspacePathChild({ rootPath: parent, relativePath: name })
  requireWorkspacePath(workspace, path)
  return path
}

export function containsPath(parent: string, path: string): boolean {
  return createWorkspacePathRelative({ rootPath: parent, path }) !== null
}

export function entryExists(workspace: PersistedWorkspaceRecord, path: string): boolean {
  return Boolean(workspace.files[path] || workspace.resources[path] || workspace.filePaths?.includes(path) || workspace.folders?.includes(path))
}

export function ensureParents(workspace: PersistedWorkspaceRecord, path: string) {
  const folders = new Set(workspace.folders)
  let parent = createWorkspacePathParent(path)
  while (parent !== workspace.rootPath && requireWorkspacePath(workspace, parent)) {
    if (workspace.files[parent] || workspace.resources[parent]) throw new Error('A file occupies the parent directory')
    folders.add(parent)
    parent = createWorkspacePathParent(parent)
  }
  workspace.folders = [...folders].sort()
}

export function moveEntry(workspace: PersistedWorkspaceRecord, from: string, to: string): PersistedWorkspaceRecord {
  if (!requireWorkspacePath(workspace, from) || !requireWorkspacePath(workspace, to)) throw new Error('Cannot move the workspace root')
  if (containsPath(from, to)) throw new Error('Cannot move a directory into itself')
  if (!entryExists(workspace, from)) throw new Error('The file no longer exists')
  if (entryExists(workspace, to)) throw new Error('A file or folder already has that name')
  const remap = (path: string | null): string | null => {
    if (!path) return path
    const relative = createWorkspacePathRelative({ rootPath: from, path })
    return relative === null ? path : relative ? createWorkspacePathChild({ rootPath: to, relativePath: relative }) : to
  }
  const next = structuredClone(workspace)
  next.files = Object.fromEntries(Object.entries(next.files).map(([path, file]) => [remap(path)!, { ...file, path: remap(path)! }]))
  next.resources = Object.fromEntries(Object.entries(next.resources).map(([path, file]) => [remap(path)!, { ...file, path: remap(path)! }]))
  next.entryModes = Object.fromEntries(Object.entries(next.entryModes ?? {}).map(([path, mode]) => [remap(path)!, mode]))
  next.folders = (next.folders ?? []).map((path) => remap(path)!)
  next.mainFilePath = remap(next.mainFilePath)
  next.activeSourceFilePath = remap(next.activeSourceFilePath)
  if (next.documentFileNavigationPolicy) {
    next.documentFileNavigationPolicy = {
      focusFilePath: remap(next.documentFileNavigationPolicy.focusFilePath),
      visibilityOverrides: Object.fromEntries(Object.entries(next.documentFileNavigationPolicy.visibilityOverrides)
        .map(([path, visibility]) => [remap(path)!, visibility]))
    }
  }
  ensureParents(next, to)
  next.filePaths = [...new Set([...(workspace.filePaths ?? []).map((path) => remap(path)!), ...Object.keys(next.files), ...Object.keys(next.resources)])].sort()
  return next
}

export function removeEntry(workspace: PersistedWorkspaceRecord, path: string): PersistedWorkspaceRecord {
  if (!requireWorkspacePath(workspace, path)) throw new Error('Cannot delete the workspace root')
  const next = structuredClone(workspace)
  next.files = Object.fromEntries(Object.entries(next.files).filter(([candidate]) => !containsPath(path, candidate)))
  next.resources = Object.fromEntries(Object.entries(next.resources).filter(([candidate]) => !containsPath(path, candidate)))
  next.entryModes = Object.fromEntries(Object.entries(next.entryModes ?? {}).filter(([candidate]) => !containsPath(path, candidate)))
  next.folders = next.folders?.filter((candidate) => !containsPath(path, candidate))
  if (next.mainFilePath && containsPath(path, next.mainFilePath)) next.mainFilePath = null
  if (next.activeSourceFilePath && containsPath(path, next.activeSourceFilePath)) next.activeSourceFilePath = null
  if (next.documentFileNavigationPolicy) {
    const policy = next.documentFileNavigationPolicy
    policy.focusFilePath = policy.focusFilePath && containsPath(path, policy.focusFilePath) ? null : policy.focusFilePath
    policy.visibilityOverrides = Object.fromEntries(Object.entries(policy.visibilityOverrides).filter(([candidate]) => !containsPath(path, candidate)))
  }
  next.filePaths = [...new Set([...(workspace.filePaths ?? []).filter((candidate) => !containsPath(path, candidate)), ...Object.keys(next.files), ...Object.keys(next.resources)])].sort()
  return next
}

/** Compare only canonical bytes; navigation and preview metadata do not conflict. */
export function conflictingPaths(current: PersistedWorkspaceRecord, baseline: PersistedWorkspaceRecord): string[] {
  const paths = new Set([...Object.keys(current.files), ...Object.keys(baseline.files),
    ...Object.keys(current.resources), ...Object.keys(baseline.resources)])
  return [...paths].filter((path) => current.files[path]?.contents !== baseline.files[path]?.contents ||
    current.resources[path]?.contentsBase64 !== baseline.resources[path]?.contentsBase64)
}

export function validateWorkspace(workspace: PersistedWorkspaceRecord) {
  if (!workspace.rootPath || !workspace.files || !workspace.resources) throw new Error('Invalid workspace record')
  if (workspace.entryModes) workspace.entryModes = { ...copyWorkspaceEntryModes(workspace.rootPath, workspace.entryModes) }
  for (const [path, file] of Object.entries(workspace.files)) {
    if (!requireWorkspacePath(workspace, path) || path !== file.path || typeof file.contents !== 'string') throw new Error('Invalid source file')
    if (workspace.resources[path]) throw new Error('Source file conflicts with a binary resource')
  }
  for (const [path, resource] of Object.entries(workspace.resources)) {
    if (!requireWorkspacePath(workspace, path) || path !== resource.path || typeof resource.contentsBase64 !== 'string') throw new Error('Invalid resource file')
  }
  for (const path of workspace.folders ?? []) requireWorkspacePath(workspace, path)
  if (workspace.mainFilePath && !workspace.files[workspace.mainFilePath]) throw new Error('Workspace main file is missing')
  const folders = new Set(workspace.folders)
  for (const path of [...Object.keys(workspace.files), ...Object.keys(workspace.resources), ...folders]) {
    if (folders.has(path) && (workspace.files[path] || workspace.resources[path])) throw new Error('A file conflicts with a folder')
    ensureParents(workspace, path)
  }
}

/** Apply only changes since the caller's baseline, preserving independent tab edits. */
export function mergeWorkspaceChanges(
  current: PersistedWorkspaceRecord,
  baseline: PersistedWorkspaceRecord,
  desired: PersistedWorkspaceRecord
): { workspace: PersistedWorkspaceRecord; conflicts: string[] } {
  if (current.rootPath !== baseline.rootPath || current.rootPath !== desired.rootPath) throw new Error('Workspace baseline does not match')
  const changed = conflictingPaths(desired, baseline)
  const external = new Set(conflictingPaths(current, baseline))
  const notApplied = new Set(conflictingPaths(current, desired))
  const conflicts = changed.filter((path) => external.has(path) && notApplied.has(path))
  const next = structuredClone(current)
  const modes = { ...current.entryModes }
  for (const path of new Set([...Object.keys(baseline.entryModes ?? {}), ...Object.keys(desired.entryModes ?? {})])) {
    const before = baseline.entryModes?.[path], after = desired.entryModes?.[path], actual = current.entryModes?.[path]
    if (before === after) continue
    if (actual !== before && actual !== after) { conflicts.push(path); continue }
    if (after === undefined) delete modes[path]; else modes[path] = after
  }
  next.entryModes = modes
  for (const path of changed) {
    delete next.files[path]
    delete next.resources[path]
    if (desired.files[path]) next.files[path] = { ...desired.files[path] }
    if (desired.resources[path]) next.resources[path] = { ...desired.resources[path] }
  }
  const beforeFolders = new Set(baseline.folders)
  const afterFolders = new Set(desired.folders)
  const folders = new Set(next.folders)
  for (const path of beforeFolders) if (!afterFolders.has(path)) folders.delete(path)
  for (const path of afterFolders) if (!beforeFolders.has(path)) folders.add(path)
  next.folders = [...folders]
  next.rootAccess = 'memory'
  next.mainFilePath = desired.mainFilePath && next.files[desired.mainFilePath] ? desired.mainFilePath : null
  next.activeSourceFilePath = desired.activeSourceFilePath && next.files[desired.activeSourceFilePath] ? desired.activeSourceFilePath : null
  next.documentFileNavigationPolicy = desired.documentFileNavigationPolicy
  const index = new Set(current.filePaths ?? [...Object.keys(current.files), ...Object.keys(current.resources)])
  const desiredIndex = new Set(desired.filePaths ?? [...Object.keys(desired.files), ...Object.keys(desired.resources)])
  for (const path of baseline.filePaths ?? []) if (!desiredIndex.has(path)) index.delete(path)
  for (const path of desiredIndex) index.add(path)
  next.filePaths = [...new Set([...index, ...Object.keys(next.files), ...Object.keys(next.resources)])].sort()
  if (!conflicts.length) validateWorkspace(next)
  return { workspace: next, conflicts }
}

export function rebaseWorkspace(workspace: PersistedWorkspaceRecord, rootPath: string): PersistedWorkspaceRecord {
  const remap = (path: string | null): string | null => path === null ? null :
    createWorkspacePathChild({ rootPath, relativePath: requireWorkspacePath(workspace, path) })
  const next = structuredClone(workspace)
  next.rootPath = rootPath
  next.rootAccess = 'memory'
  delete next.diskRevision
  next.files = Object.fromEntries(Object.values(workspace.files).map((file) => [remap(file.path)!, { ...file, path: remap(file.path)! }]))
  next.resources = Object.fromEntries(Object.values(workspace.resources).map((file) => [remap(file.path)!, { ...file, path: remap(file.path)! }]))
  next.folders = workspace.folders?.map((path) => remap(path)!)
  next.mainFilePath = remap(workspace.mainFilePath)
  next.activeSourceFilePath = remap(workspace.activeSourceFilePath)
  if (workspace.documentFileNavigationPolicy) next.documentFileNavigationPolicy = {
    focusFilePath: remap(workspace.documentFileNavigationPolicy.focusFilePath),
    visibilityOverrides: Object.fromEntries(Object.entries(workspace.documentFileNavigationPolicy.visibilityOverrides)
      .map(([path, visibility]) => [remap(path)!, visibility]))
  }
  next.filePaths = [...new Set([...(workspace.filePaths ?? []).map((path) => remap(path)!), ...Object.keys(next.files), ...Object.keys(next.resources)])].sort()
  return next
}
