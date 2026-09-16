import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { decodeWorkspaceFileContents, type WorkspaceFileChange } from './file-changes'

/** Translate admitted desktop bytes and directory metadata to the same guarded transaction used by standalone clients. */
export async function commitWorkspaceFileChanges(rootPath: string, changes: WorkspaceFileChange[],
  beforeFolders: readonly string[] = [], folders: readonly string[] = beforeFolders, entryModes: Readonly<Record<string, number>> = {}): Promise<void> {
  const relative = (path: string) => {
    const value = createWorkspacePathRelative({ rootPath, path })
    if (!value) throw new Error('A workspace transaction path escapes its root')
    return value
  }
  const before = new Set(beforeFolders), after = new Set(folders)
  const directories = [...new Set([...before, ...after])].filter(path => before.has(path) !== after.has(path))
    .map(path => ({ directory: relative(path), expected: before.has(path), next: after.has(path), creationMode: entryModes[path] }))
  if (!changes.length && !directories.length) return
  const commands = createNodeWorkspaceFileCommands(await realpath(rootPath))
  try {
    await commands.apply(changes.map(change => {
      if (change.expected === undefined) throw new Error('Load the original bytes before replacing this file')
      return { file: relative(change.path), bytes: change.next ? decodeWorkspaceFileContents(change.next) : null,
        creationMode: entryModes[change.path],
        expectedVersion: change.expected ? createHash('sha256').update(decodeWorkspaceFileContents(change.expected)).digest('hex') : null }
    }), undefined, directories)
  } finally { await commands.close() }
}
