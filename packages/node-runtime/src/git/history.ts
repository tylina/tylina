import type {
  WorkspaceGitChange,
  WorkspaceGitCommit,
  WorkspaceGitCommitDetail,
  WorkspaceGitHistoryApi,
  WorkspaceGitDiff,
  WorkspaceGitSnapshotComparison
} from '@tylina/editor-host/workspace-git'
import { encodeBase64 } from '@tylina/editor-host/base64'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { relative, sep } from 'node:path'
import { decodeGitPath, locateRepository, runGit } from './process'
import { makeChange, parseCommit, validateGitPath, type GitFileEntry, type ParsedCommit } from './status'
import type { GitLocation } from './process'

const PAGE_SIZE = 30
const MAX_TEXT_DIFF_BYTES = 2 * 1024 * 1024
const MAX_SNAPSHOT_FILES = 4096
const MAX_SNAPSHOT_RESPONSE_BYTES = 48 * 1024 * 1024

export function createNodeGitHistory(): WorkspaceGitHistoryApi {
  const api: WorkspaceGitHistoryApi = {
    async list({ rootPath, cursor }, signal) {
      signal?.throwIfAborted()
      const location = await requireHistoryRepository(rootPath)
      const head = cursor?.commit ?? await optionalHead(location.rootPath)
      if (!head) return { commits: [], nextCursor: null }
      requireOid(head)
      const ids = (await runGit(location.rootPath, ['rev-list', '--first-parent', '--max-count', String(PAGE_SIZE + 1), head]))
        .toString('ascii').trim().split(/\r?\n/).filter(Boolean)
      const more = ids.length > PAGE_SIZE
      const page = ids.slice(0, PAGE_SIZE)
      const commits: Awaited<ReturnType<typeof summary>>[] = []
      for (const oid of page) {
        signal?.throwIfAborted()
        const parsed = await readCommit(location.rootPath, oid)
        commits.push(await summary(location.rootPath, parsed))
      }
      return { commits, nextCursor: more ? { commit: ids[PAGE_SIZE]! } : null }
    },

    async read({ rootPath, oid, parent = 0 }, signal) {
      signal?.throwIfAborted()
      const location = await requireHistoryRepository(rootPath)
      const parsed = await readCommit(location.rootPath, oid)
      if (!Number.isSafeInteger(parent) || parent < 0 || parent >= Math.max(1, parsed.parents.length)) {
        throw new Error('Choose a valid commit parent')
      }
      const parentOid = parsed.parents[parent] ?? null
      const [before, after] = await Promise.all([
        parentOid ? readCommit(location.rootPath, parentOid) : Promise.resolve(null),
        readWorkspaceTree(location, parsed.tree, signal)
      ])
      const previous = before
        ? await readWorkspaceTree(location, before.tree, signal)
        : new Map<string, GitFileEntry>()
      const changes = diffTrees(previous, after)
      const commit: WorkspaceGitCommit = {
        ...parsed,
        unpublished: await isUnpublished(location.rootPath, oid)
      }
      signal?.throwIfAborted()
      return { commit, parent: parentOid, changes } satisfies WorkspaceGitCommitDetail
    },

    async diff(request, signal) {
      const result = await api.pathDiff(request, signal)
      if (!result) throw new Error('This file is not part of the selected commit comparison')
      return result
    },

    async pathDiff({ rootPath, oid, parent = 0, path }, signal) {
      signal?.throwIfAborted()
      const location = await requireHistoryRepository(rootPath)
      validateGitPath(location.workspaceRoot, path)
      const commit = await readCommit(location.rootPath, oid)
      if (!Number.isSafeInteger(parent) || parent < 0 || parent >= Math.max(1, commit.parents.length)) {
        throw new Error('Choose a valid commit parent')
      }
      const prefix = workspaceGitPrefix(location)
      const repositoryPath = prefix ? `${prefix}/${path}` : path
      const parentOid = commit.parents[parent] ?? null
      const [before, after] = await Promise.all([
        parentOid ? readTreeEntry(location.rootPath, parentOid, repositoryPath, signal) : undefined,
        readTreeEntry(location.rootPath, commit.oid, repositoryPath, signal)
      ])
      if (before?.oid === after?.oid && before?.mode === after?.mode) return null
      const [beforeSide, afterSide] = await Promise.all([
        readDiffSide(location.rootPath, before, path, signal),
        readDiffSide(location.rootPath, after, path, signal)
      ])
      return {
        path,
        before: beforeSide,
        after: afterSide
      } satisfies WorkspaceGitDiff
    },

    async snapshot({ rootPath, oid, parent = 0 }, signal) {
      signal?.throwIfAborted()
      const location = await requireHistoryRepository(rootPath)
      const commit = await readCommit(location.rootPath, oid)
      if (!Number.isSafeInteger(parent) || parent < 0 || parent >= Math.max(1, commit.parents.length)) {
        throw new Error('Choose a valid commit parent')
      }
      const parentOid = commit.parents[parent] ?? null
      const [before, after] = await Promise.all([
        parentOid
          ? readCommit(location.rootPath, parentOid)
            .then((value) => readWorkspaceTree(location, value.tree, signal))
          : Promise.resolve(new Map<string, GitFileEntry>()),
        readWorkspaceTree(location, commit.tree, signal)
      ])
      return materializeSnapshotComparison({
        rootPath: location.rootPath,
        beforeOid: parentOid,
        before,
        afterOid: commit.oid,
        after,
        signal
      })
    }
  }
  return api
}

async function readTreeEntry(
  rootPath: string,
  treeish: string,
  path: string,
  signal?: AbortSignal
): Promise<GitFileEntry | undefined> {
  const output = await runGit(
    rootPath,
    ['ls-tree', '-z', treeish, '--', `:(literal)${path}`],
    undefined,
    {},
    signal
  )
  if (output.length === 0) return undefined
  if (output.at(-1) !== 0 || output.indexOf(0) !== output.length - 1) {
    throw new Error('Git returned an ambiguous path entry')
  }
  const record = output.subarray(0, -1)
  const tab = record.indexOf(0x09)
  if (tab < 0) throw new Error('Git returned a malformed path entry')
  const [mode, type, oid, extra] = record.subarray(0, tab).toString('ascii').split(' ')
  const returnedPath = decodeGitPath(record.subarray(tab + 1))
  if (extra !== undefined || !mode || type !== 'blob' || !oid || returnedPath !== path) {
    throw new Error('Git returned an invalid path entry')
  }
  return { mode, oid }
}

export async function readCommit(rootPath: string, oid: string): Promise<ParsedCommit> {
  requireOid(oid)
  const type = (await runGit(rootPath, ['cat-file', '-t', oid])).toString('ascii').trim()
  if (type !== 'commit') throw new Error('The selected Git object is not a commit')
  return parseCommit(await runGit(rootPath, ['cat-file', 'commit', oid]), oid)
}

export async function readTree(
  rootPath: string,
  oid: string,
  signal?: AbortSignal
): Promise<Map<string, GitFileEntry>> {
  requireOid(oid)
  const output = await runGit(
    rootPath,
    ['ls-tree', '-r', '-z', '--full-tree', oid],
    undefined,
    {},
    signal
  )
  const files = new Map<string, GitFileEntry>()
  for (let start = 0; start < output.length;) {
    const end = output.indexOf(0, start)
    const stop = end < 0 ? output.length : end
    if (stop === start) { start = stop + 1; continue }
    const record = output.subarray(start, stop)
    const tab = record.indexOf(0x09)
    if (tab < 0) throw new Error('Git returned a malformed tree entry')
    const header = record.subarray(0, tab).toString('ascii').split(' ')
    const path = decodeGitPath(record.subarray(tab + 1))
    if (header.length !== 3 || !header[0] || !header[2]) throw new Error('Git returned a malformed tree entry')
    validateGitPath(rootPath, path)
    files.set(path, { mode: header[0], oid: header[2] })
    start = stop + 1
  }
  return files
}

async function readWorkspaceTree(
  location: GitLocation,
  oid: string,
  signal?: AbortSignal
): Promise<Map<string, GitFileEntry>> {
  const tree = await readTree(location.rootPath, oid, signal)
  return scopeGitTreeToWorkspace(location, tree)
}

export function scopeGitTreeToWorkspace(
  location: GitLocation,
  tree: ReadonlyMap<string, GitFileEntry>
): Map<string, GitFileEntry> {
  const prefix = workspaceGitPrefix(location)
  if (!prefix) return new Map(tree)
  const scoped = new Map<string, GitFileEntry>()
  const start = `${prefix}/`
  for (const [path, entry] of tree) {
    if (path.startsWith(start)) scoped.set(path.slice(start.length), entry)
  }
  return scoped
}

export function workspaceGitPrefix(location: GitLocation): string {
  const native = relative(location.rootPath, location.workspaceRoot)
  if (!native || native === '.') return ''
  if (native === '..' || native.startsWith(`..${sep}`)) {
    throw new Error('The opened workspace is outside the discovered Git repository')
  }
  return native.split(sep).join('/')
}

export async function materializeSnapshotComparison({
  rootPath,
  beforeOid,
  before,
  afterOid,
  after,
  signal
}: {
  rootPath: string
  beforeOid: string | null
  before: Map<string, GitFileEntry>
  afterOid: string
  after: Map<string, GitFileEntry>
  signal?: AbortSignal
}): Promise<WorkspaceGitSnapshotComparison> {
  const supported = (files: Map<string, GitFileEntry>) =>
    [...files].filter(([, entry]) => entry.mode === '100644' || entry.mode === '100755')
  const beforeFiles = supported(before)
  const afterFiles = supported(after)
  if (beforeFiles.length > MAX_SNAPSHOT_FILES || afterFiles.length > MAX_SNAPSHOT_FILES) {
    throw new Error(`The Git visual snapshot exceeds ${MAX_SNAPSHOT_FILES} files`)
  }

  const uniqueOids = [...new Set([...beforeFiles, ...afterFiles].map(([, entry]) => entry.oid))]
  const sizes = await readBlobSizes(rootPath, uniqueOids, signal)
  const responseBytes = [...beforeFiles, ...afterFiles]
    .reduce((total, [, entry]) => total + (sizes.get(entry.oid) ?? 0), 0)
  if (responseBytes > MAX_SNAPSHOT_RESPONSE_BYTES) {
    throw new Error('The Git visual snapshot exceeds the 48 MB comparison limit')
  }
  const blobs = await readBlobs(rootPath, uniqueOids, sizes, signal)
  const project = (files: Array<[string, GitFileEntry]>) => files.map(([path, entry]) => {
    const bytes = blobs.get(entry.oid)
    if (!bytes) throw new Error('Git returned an incomplete visual snapshot')
    const text = decodeEditableUtf8Text(bytes, path)
    return {
      path,
      mode: Number.parseInt(entry.mode, 8) & 0o777,
      size: bytes.length,
      ...(text === null ? { contentsBase64: encodeBase64(bytes) } : { text })
    }
  })
  signal?.throwIfAborted()
  return {
    before: { oid: beforeOid, entries: project(beforeFiles) },
    after: { oid: afterOid, entries: project(afterFiles) }
  }
}

async function readBlobSizes(
  rootPath: string,
  oids: readonly string[],
  signal?: AbortSignal
): Promise<Map<string, number>> {
  if (oids.length === 0) return new Map()
  const output = await runGit(
    rootPath,
    ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'],
    Buffer.from(`${oids.join('\n')}\n`, 'ascii'),
    {},
    signal
  )
  const lines = output.toString('ascii').trimEnd().split('\n')
  if (lines.length !== oids.length) throw new Error('Git returned an incomplete blob index')
  const sizes = new Map<string, number>()
  lines.forEach((line, index) => {
    const [oid, type, rawSize, extra] = line.split(' ')
    const size = Number(rawSize)
    if (extra !== undefined || oid !== oids[index] || type !== 'blob' ||
      !Number.isSafeInteger(size) || size < 0 || size > MAX_SNAPSHOT_RESPONSE_BYTES) {
      throw new Error('Git returned an invalid visual snapshot blob')
    }
    sizes.set(oid, size)
  })
  return sizes
}

async function readBlobs(
  rootPath: string,
  oids: readonly string[],
  sizes: ReadonlyMap<string, number>,
  signal?: AbortSignal
): Promise<Map<string, Buffer>> {
  if (oids.length === 0) return new Map()
  const output = await runGit(
    rootPath,
    ['cat-file', '--batch'],
    Buffer.from(`${oids.join('\n')}\n`, 'ascii'),
    {},
    signal
  )
  const blobs = new Map<string, Buffer>()
  let cursor = 0
  for (const expectedOid of oids) {
    const headerEnd = output.indexOf(0x0a, cursor)
    if (headerEnd < 0) throw new Error('Git returned a malformed visual snapshot')
    const [oid, type, rawSize, extra] = output.subarray(cursor, headerEnd).toString('ascii').split(' ')
    const size = Number(rawSize)
    if (extra !== undefined || oid !== expectedOid || type !== 'blob' || size !== sizes.get(oid)) {
      throw new Error('Git returned a mismatched visual snapshot blob')
    }
    const start = headerEnd + 1
    const end = start + size
    if (end >= output.length || output[end] !== 0x0a) {
      throw new Error('Git returned a truncated visual snapshot blob')
    }
    blobs.set(oid, output.subarray(start, end))
    cursor = end + 1
  }
  if (cursor !== output.length) throw new Error('Git returned trailing visual snapshot data')
  return blobs
}

async function summary(rootPath: string, commit: ParsedCommit) {
  return {
    oid: commit.oid,
    parents: commit.parents,
    author: commit.author,
    timestamp: commit.timestamp,
    message: commit.message,
    unpublished: await isUnpublished(rootPath, commit.oid)
  }
}

export async function readDiffSide(
  rootPath: string,
  entry: GitFileEntry | undefined,
  path: string,
  signal?: AbortSignal
) {
  if (!entry) return null
  if (entry.mode === '160000') return { text: null, size: 0 }
  const type = (await runGit(rootPath, ['cat-file', '-t', entry.oid], undefined, {}, signal))
    .toString('ascii').trim()
  if (type !== 'blob') return { text: null, size: 0 }
  const size = Number((await runGit(rootPath, ['cat-file', '-s', entry.oid], undefined, {}, signal))
    .toString('ascii').trim())
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Git returned an invalid blob size')
  if (size > MAX_TEXT_DIFF_BYTES) return { text: null, size }
  const bytes = await runGit(rootPath, ['cat-file', 'blob', entry.oid], undefined, {}, signal)
  if (bytes.length !== size) throw new Error('Git returned a truncated blob')
  return { text: decodeEditableUtf8Text(bytes, path), size }
}

export function diffTrees(before: Map<string, GitFileEntry>, after: Map<string, GitFileEntry>): WorkspaceGitChange[] {
  const changes: WorkspaceGitChange[] = []
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const left = before.get(path), right = after.get(path)
    if (left?.oid === right?.oid && left?.mode === right?.mode) continue
    changes.push(makeChange(path, left?.oid ?? null, right?.oid ?? null))
  }
  return changes.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
}

async function isUnpublished(rootPath: string, oid: string): Promise<boolean> {
  const headRef = await optionalGit(rootPath, ['symbolic-ref', '--quiet', 'HEAD'])
  if (!headRef) return true
  const ref = headRef.toString('utf8').trim()
  if (!ref.startsWith('refs/heads/')) return true
  const upstream = (await runGit(rootPath, ['for-each-ref', '--format=%(upstream)', ref])).toString('utf8').trim()
  if (!upstream) return true
  try {
    await runGit(rootPath, ['merge-base', '--is-ancestor', oid, upstream])
    return false
  } catch (error) {
    if (error && typeof error === 'object' && 'exitCode' in error && error.exitCode === 1) return true
    throw error
  }
}

async function optionalHead(rootPath: string): Promise<string | null> {
  const output = await optionalGit(rootPath, ['rev-parse', '--verify', 'HEAD'])
  return output?.toString('ascii').trim() || null
}

async function optionalGit(rootPath: string, args: string[]): Promise<Buffer | null> {
  try { return await runGit(rootPath, args) }
  catch (error) {
    if (error && typeof error === 'object' && 'exitCode' in error
      && (error.exitCode === 1 || error.exitCode === 128 && 'message' in error
        && /Needed a single revision|unknown revision/i.test(String(error.message)))) return null
    throw error
  }
}

async function requireHistoryRepository(rootPath: string) {
  const location = await locateRepository(rootPath)
  if (!location) throw new Error('Initialize Git for this workspace first')
  return location
}

function requireOid(value: string): void {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)) throw new Error('Invalid Git object ID')
}
