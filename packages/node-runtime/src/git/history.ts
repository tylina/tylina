import type {
  WorkspaceGitChange,
  WorkspaceGitCommit,
  WorkspaceGitCommitDetail,
  WorkspaceGitHistoryApi,
  WorkspaceGitDiff
} from '@tylina/editor-host/workspace-git'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { decodeGitPath, locateRepository, runGit } from './process'
import { makeChange, parseCommit, validateGitPath, type GitFileEntry, type ParsedCommit } from './status'

const PAGE_SIZE = 30
const MAX_TEXT_DIFF_BYTES = 2 * 1024 * 1024

export function createNodeGitHistory(): WorkspaceGitHistoryApi {
  return {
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
        readTree(location.rootPath, parsed.tree)
      ])
      const previous = before ? await readTree(location.rootPath, before.tree) : new Map<string, GitFileEntry>()
      const changes = diffTrees(previous, after)
      const commit: WorkspaceGitCommit = {
        ...parsed,
        unpublished: await isUnpublished(location.rootPath, oid)
      }
      signal?.throwIfAborted()
      return { commit, parent: parentOid, changes } satisfies WorkspaceGitCommitDetail
    },

    async diff({ rootPath, oid, parent = 0, path }, signal) {
      const detail = await this.read({ rootPath, oid, parent }, signal)
      const change = detail.changes.find((item) => item.path === path)
      if (!change) throw new Error('This file is not part of the selected commit comparison')
      const location = await requireHistoryRepository(rootPath)
      const [beforeFiles, afterFiles] = await Promise.all([
        detail.parent ? readCommit(location.rootPath, detail.parent).then((commit) => readTree(location.rootPath, commit.tree))
          : Promise.resolve(new Map<string, GitFileEntry>()),
        readTree(location.rootPath, detail.commit.tree)
      ])
      return {
        path,
        before: await readDiffSide(location.rootPath, beforeFiles.get(path), path),
        after: await readDiffSide(location.rootPath, afterFiles.get(path), path)
      } satisfies WorkspaceGitDiff
    }
  }
}

export async function readCommit(rootPath: string, oid: string): Promise<ParsedCommit> {
  requireOid(oid)
  const type = (await runGit(rootPath, ['cat-file', '-t', oid])).toString('ascii').trim()
  if (type !== 'commit') throw new Error('The selected Git object is not a commit')
  return parseCommit(await runGit(rootPath, ['cat-file', 'commit', oid]), oid)
}

export async function readTree(rootPath: string, oid: string): Promise<Map<string, GitFileEntry>> {
  requireOid(oid)
  const output = await runGit(rootPath, ['ls-tree', '-r', '-z', '--full-tree', oid])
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

export async function readDiffSide(rootPath: string, entry: GitFileEntry | undefined, path: string) {
  if (!entry) return null
  if (entry.mode === '160000') return { text: null, size: 0 }
  const type = (await runGit(rootPath, ['cat-file', '-t', entry.oid])).toString('ascii').trim()
  if (type !== 'blob') return { text: null, size: 0 }
  const size = Number((await runGit(rootPath, ['cat-file', '-s', entry.oid])).toString('ascii').trim())
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Git returned an invalid blob size')
  if (size > MAX_TEXT_DIFF_BYTES) return { text: null, size }
  const bytes = await runGit(rootPath, ['cat-file', 'blob', entry.oid])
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
