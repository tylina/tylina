import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

interface FileContents { encoding: 'utf8' | 'base64'; contents: string }
export interface WorkspaceFileChange {
  path: string
  /** Null is absent; undefined means present but its bytes have not been loaded. */
  expected: FileContents | null | undefined
  next: FileContents | null
}

/** Keep references to admitted strings; decode one changed file at a time in the disk writer. */
export function createWorkspaceFileChanges(
  workspace: PersistedWorkspaceRecord, baseline: PersistedWorkspaceRecord
): WorkspaceFileChange[] {
  const changes = new Map<string, WorkspaceFileChange>()
  const expected = (path: string): FileContents | null | undefined => {
    const text = baseline.files[path], resource = baseline.resources[path]
    if (text && resource) throw new Error('A workspace path cannot contain both text and a resource')
    if (text) return { encoding: 'utf8', contents: text.contents }
    if (resource) return resource.contentsBase64 === undefined ? undefined
      : { encoding: 'base64', contents: resource.contentsBase64 }
    return null
  }
  for (const file of Object.values(workspace.files)) {
    if (workspace.resources[file.path]) throw new Error('A workspace path cannot contain both text and a resource')
    if (baseline.files[file.path]?.contents !== file.contents) {
      changes.set(file.path, { path: file.path, expected: expected(file.path), next: { encoding: 'utf8', contents: file.contents } })
    }
  }
  for (const resource of Object.values(workspace.resources)) {
    if (resource.contentsBase64 !== undefined && baseline.resources[resource.path]?.contentsBase64 !== resource.contentsBase64) {
      changes.set(resource.path, { path: resource.path, expected: expected(resource.path),
        next: { encoding: 'base64', contents: resource.contentsBase64 } })
    }
  }
  // Only remove known baseline entries explicitly absent from both canonical maps and the retained path index.
  // An unloaded model or resource is never a deletion. An unknown baseline still requires conflict resolution.
  if (workspace.filePaths) {
    const retained = new Set(workspace.filePaths)
    for (const path of new Set([...Object.keys(baseline.files), ...Object.keys(baseline.resources)])) {
      if (path !== workspace.mainFilePath && !workspace.files[path] && !workspace.resources[path] && !retained.has(path)) {
        changes.set(path, { path, expected: expected(path), next: null })
      }
    }
  }
  return [...changes.values()]
}

export function decodeWorkspaceFileContents(value: FileContents): Buffer<ArrayBuffer> {
  return Buffer.from(value.contents, value.encoding)
}
