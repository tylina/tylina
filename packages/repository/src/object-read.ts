import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { requireObjectId, type GitCommit } from './objects'

/** Decode real Git objects; never reconstruct signed commits from display metadata. */
export function readGitCommit(bytes: Uint8Array): GitCommit {
  if (bytes.length > 1024 * 1024) throw new Error('The Git commit exceeds the history size limit')
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const boundary = source.indexOf('\n\n')
  if (boundary < 0) throw new Error('The Git commit has no message boundary')
  const headers = new Map<string, string[]>()
  for (const line of source.slice(0, boundary).split('\n')) {
    if (line.startsWith(' ')) continue // Continuation of an optional signature header.
    const space = line.indexOf(' ')
    if (space < 1) throw new Error('The Git commit has an invalid header')
    const name = line.slice(0, space), values = headers.get(name) ?? []
    headers.set(name, [...values, line.slice(space + 1)])
  }
  const tree = headers.get('tree'), authors = headers.get('author')
  if (tree?.length !== 1 || authors?.length !== 1) throw new Error('The Git commit is missing its tree or author')
  requireObjectId(tree[0])
  const parents = headers.get('parent') ?? []
  parents.forEach(requireObjectId)
  const author = /^(.*) <([^<>]*)> (-?\d+) ([+-]\d{4})$/u.exec(authors[0])
  if (!author || !Number.isSafeInteger(Number(author[3])) || !Number.isFinite(new Date(Number(author[3]) * 1000).getTime())) throw new Error('The Git commit has an invalid author date')
  return { tree: tree[0], parents, author: { name: author[1], email: author[2] }, timestamp: Number(author[3]),
    message: source.slice(boundary + 2) }
}

export interface GitTreeEntry { name: string; oid: string; mode: '40000' | '100644' | '100755' }
export function readGitTree(bytes: Uint8Array): GitTreeEntry[] {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('The Git tree exceeds the history size limit')
  const entries: GitTreeEntry[] = [], names = new Set<string>()
  let offset = 0
  while (offset < bytes.length) {
    const space = bytes.indexOf(32, offset), zero = bytes.indexOf(0, offset)
    if (space < offset || zero <= space || zero + 21 > bytes.length) throw new Error('The Git tree is truncated')
    const mode = new TextDecoder().decode(bytes.subarray(offset, space))
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(space + 1, zero))
    if (!isCanonicalVirtualWorkspaceRelativePath(name) || name.includes('/') || names.has(name)) throw new Error('The Git tree has an invalid or duplicate name')
    if (mode !== '40000' && mode !== '100644' && mode !== '100755') throw new Error('History for symlinks or submodules is not yet supported')
    const oid = Array.from(bytes.subarray(zero + 1, zero + 21), (byte) => byte.toString(16).padStart(2, '0')).join('')
    entries.push({ mode, name, oid }); names.add(name); offset = zero + 21
  }
  return entries
}
