import { realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, posix, relative, resolve, sep } from 'node:path'
import { createNodeWorkspaceFileSystem } from './file-system'
import { commitProjectSnapshot } from './commit'
import { fileSizeLimit, readProjectFile, workspaceFileLimit, workspaceSizeLimit, type DiskSnapshot } from './snapshot'
import { requireWorkspaceRelativePath } from './paths'

/** An explicit file import reads only selected subtrees, then publishes through the shared guarded writer. */
export async function importNodeWorkspaceEntries(root: string, sources: string[], parent: string, signal?: AbortSignal) {
  const targetRoot = await realpath(root), targetFs = createNodeWorkspaceFileSystem(targetRoot)
  if (parent) requireWorkspaceRelativePath(parent)
  if ((await targetFs.stat(parent, signal))?.kind !== 'directory') throw new Error('The import destination is not a directory')
  const selected = [...new Set(sources.map(path => resolve(path)))]
  if (!selected.length || selected.length > workspaceFileLimit) throw new Error('Select 1–4096 import entries')
  const before: DiskSnapshot = { files: new Map(), folders: new Set(), revision: '' }
  const desired: DiskSnapshot = { files: new Map(), folders: new Set(), folderModes: new Map(), revision: '' }
  const files: { root: string; source: string; destination: string; version: string }[] = []
  const destinations = new Set<string>()
  let totalBytes = 0
  for (const selectedPath of selected) {
    signal?.throwIfAborted()
    const sourceRoot = await realpath(dirname(selectedPath)), name = basename(selectedPath)
    const fromTarget = relative(targetRoot, resolve(sourceRoot, name))
    if (!isAbsolute(fromTarget) && fromTarget !== '..' && !fromTarget.startsWith(`..${sep}`)) {
      throw new Error('Import source must be outside the destination workspace')
    }
    const fs = createNodeWorkspaceFileSystem(sourceRoot)
    const walk = async (path: string, destination: string): Promise<void> => {
      signal?.throwIfAborted()
      if (destinations.has(destination)) throw new Error('Import entries have the same destination')
      destinations.add(destination)
      if (destinations.size > workspaceFileLimit) throw new Error('The import exceeds 4096 entries')
      if (await targetFs.stat(destination, signal)) throw new Error('The import destination already exists')
      const info = await fs.stat(path, signal)
      if (!info) throw new Error('An import source no longer exists')
      if (info.kind === 'directory') {
        desired.folders.add(destination)
        if (info.mode !== undefined) desired.folderModes!.set(destination, info.mode)
        for (const entry of await fs.readDirectory(path, signal)) {
          await walk(posix.join(path, entry.name), posix.join(destination, entry.name))
        }
      } else {
        const size = info.size ?? 0
        totalBytes += size
        if (size > fileSizeLimit || totalBytes > workspaceSizeLimit) throw new Error('Import is limited to 64 MB per file and 128 MB total')
        files.push({ root: sourceRoot, source: path, destination, version: info.version })
      }
    }
    await walk(name, posix.join(parent, name))
  }
  for (let directory = parent; directory && directory !== '.'; directory = posix.dirname(directory)) {
    before.folders.add(directory); desired.folders.add(directory)
  }
  for (const file of files) {
    signal?.throwIfAborted()
    const content = await readProjectFile(file.root, file.source)
    if (!content || content.version !== file.version) throw new Error('An import source changed before it could be copied')
    desired.files.set(file.destination, { ...content, creationMode: content.mode })
  }
  await commitProjectSnapshot(targetRoot, before, desired, signal)
  return { files: [...desired.files.keys()], folders: [...desired.folders].filter(path => !before.folders.has(path)) }
}
