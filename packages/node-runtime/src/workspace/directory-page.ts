import { createHash } from 'node:crypto'
import { lstat, opendir } from 'node:fs/promises'
import { posix } from 'node:path'
import type { WorkspaceDirectoryPage, WorkspaceDirectoryPageRequest, WorkspaceFileStat } from '@tylina/editor-host/workspace-file-system'
import { checkWorkspacePath, excludedWorkspaceDirectories, nativeWorkspacePath } from './paths'
import { fileVersion } from './snapshot'

/** A stateless continuation keeps one-shot CLI calls usable without retaining directory handles. */
export async function readNodeDirectoryPage(root: string, path: string, request: WorkspaceDirectoryPageRequest,
  stat: (path: string, signal?: AbortSignal) => Promise<WorkspaceFileStat | null>, signal?: AbortSignal): Promise<WorkspaceDirectoryPage> {
  signal?.throwIfAborted()
  if (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > 256) throw new Error('Invalid directory page limit')
  await checkWorkspacePath(root, path || undefined)
  const native = path ? nativeWorkspacePath(root, path) : root
  const version = async () => {
    const info = await lstat(native, { bigint: true })
    if (!info.isDirectory()) throw new Error('The project directory changed')
    return createHash('sha256').update(JSON.stringify([root, path, fileVersion(info)])).digest('hex')
  }
  const identity = await version()
  let offset = 0
  if (request.cursor !== undefined) {
    const cursor = request.cursor
    let parsed: { version?: unknown; offset?: unknown }
    try {
      if (typeof cursor !== 'string' || !cursor || cursor.length > 1024) throw new Error()
      const bytes = Buffer.from(cursor, 'base64url')
      if (bytes.toString('base64url') !== cursor) throw new Error()
      parsed = JSON.parse(bytes.toString('utf8'))
      if (!parsed || typeof parsed !== 'object' || !Number.isSafeInteger(parsed.offset) || Number(parsed.offset) < 1) throw new Error()
    } catch { throw new Error('Invalid directory cursor') }
    if (parsed.version !== identity) throw new Error('The directory changed; restart listing without a cursor')
    offset = Number(parsed.offset)
  }
  const entries: WorkspaceDirectoryPage['entries'] = []
  let position = 0, full = false
  signal?.throwIfAborted()
  // Node exposes no portable directory seek. Revisit names up to the cursor, but only stat the
  // requested page. No prior names, metadata snapshots, file bytes or open cursors are retained.
  for await (const entry of await opendir(native)) {
    signal?.throwIfAborted()
    if (position++ < offset) continue
    if (excludedWorkspaceDirectories.has(entry.name) || (!entry.isFile() && !entry.isDirectory())) continue
    const info = await stat(posix.join(path, entry.name), signal)
    if (info) entries.push({ ...info, name: entry.name })
    if (entries.length === request.limit) { full = true; break }
  }
  signal?.throwIfAborted()
  await checkWorkspacePath(root, path || undefined)
  if (await version() !== identity) throw new Error('The directory changed; restart listing without a cursor')
  signal?.throwIfAborted()
  return { entries, version: identity,
    nextCursor: full ? Buffer.from(JSON.stringify({ version: identity, offset: position })).toString('base64url') : null }
}
