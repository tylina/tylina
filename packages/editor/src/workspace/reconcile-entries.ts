import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

/** A path owns either text or bytes. Keep local changes until the durability gate resolves a conflict. */
export function reconcileWorkspaceEntries(current: PersistedWorkspaceRecord, previous: PersistedWorkspaceRecord, next: PersistedWorkspaceRecord) {
  const files: PersistedWorkspaceRecord['files'] = {}, resources: PersistedWorkspaceRecord['resources'] = {}
  const nextIndex = new Set(next.filePaths ?? [...Object.keys(next.files), ...Object.keys(next.resources)])
  const currentIndex = current.filePaths ? new Set(current.filePaths) : null
  const paths = new Set([...nextIndex, ...Object.keys(next.files), ...Object.keys(next.resources),
    ...Object.keys(current.files), ...Object.keys(current.resources), ...Object.keys(previous.files), ...Object.keys(previous.resources)])
  const removed = new Set<string>()
  for (const path of paths) {
    const text = current.files[path], bytes = current.resources[path]
    const priorText = previous.files[path], priorBytes = previous.resources[path]
    const deleted = !text && !bytes && (priorText || priorBytes) && currentIndex && !currentIndex.has(path)
    if (deleted) { removed.add(path); continue }
    const edited = text ? text.contents !== priorText?.contents || Boolean(priorBytes)
      : bytes ? !priorBytes || bytes.kind !== priorBytes.kind || bytes.contentsBase64 !== priorBytes.contentsBase64 || Boolean(priorText)
        : false
    const source = edited || (!next.files[path] && !next.resources[path] && nextIndex.has(path)) ? current : next
    if (source.files[path]) files[path] = { ...source.files[path] }
    else if (source.resources[path]) resources[path] = { ...source.resources[path] }
  }
  return { files, resources, filePaths: [...new Set([...nextIndex].filter((path) => !removed.has(path)).concat(Object.keys(files), Object.keys(resources)))] }
}
/** An unchanged disk listing must not undo a directory edit which has not been saved yet. */
export function reconcileWorkspaceFolders(current: readonly string[] | undefined,
  previous: readonly string[] | undefined, incoming: readonly string[] | undefined): string[] | undefined {
  if (!current && !previous && !incoming) return undefined
  const local = new Set(current), before = new Set(previous), disk = new Set(incoming)
  return [...new Set([...local, ...before, ...disk])]
    .filter(path => local.has(path) !== before.has(path) ? local.has(path) : disk.has(path))
}
