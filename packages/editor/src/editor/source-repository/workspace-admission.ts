import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { WorkspaceSourceBaseline, WorkspaceSourceSnapshot } from './types'

/** Loading bytes adds knowledge, not an edit. Existing authored state and retained history stay authoritative. */
export function assertWorkspaceAdmission(current: WorkspaceSourceSnapshot, next: WorkspaceSourceBaseline,
  hasDetachedFile: (path: string) => boolean): void {
  if (next.folders && current.folders.some(path => !next.folders!.includes(path))) throw new Error('Workspace admission cannot remove a directory')
  for (const [path, file] of current.files) {
    if (next.files[path] !== file.text.getText()) throw new Error('Workspace admission cannot replace existing source')
  }
  for (const [path, resource] of current.resources) {
    const incoming = next.resources?.[path]
    // An unmaterialized index entry has no authored byte kind yet. The host's
    // actual read may establish text, including an empty UTF-8 file.
    if (resource.contentsBase64 === undefined && next.files[path] !== undefined && !incoming) continue
    if (!incoming || incoming.kind !== resource.kind || (resource.contentsBase64 !== undefined &&
      incoming.contentsBase64 !== resource.contentsBase64)) throw new Error('Workspace admission cannot replace an existing resource')
  }
  for (const path of [...Object.keys(next.files), ...Object.keys(next.resources ?? {})]) {
    if (!createWorkspacePathRelative({ rootPath: current.rootPath, path })) throw new Error('Workspace admission escapes its root')
    if (next.files[path] !== undefined && next.resources?.[path]) throw new Error('Workspace admission has conflicting file kinds')
    if (!current.files.has(path) && hasDetachedFile(path)) {
      throw new Error('The file belongs to retained Undo history. Resolve its external change before loading it.')
    }
  }
}
