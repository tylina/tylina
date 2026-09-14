import { createHash } from 'node:crypto'
import { lstat, readFile, readlink } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { WorkspaceGitChange, WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'
import { canonicalDirectory, decodeGitPath, GitCommandError, locateRepository, runGit, type GitLocation } from './process'

export interface GitFileEntry {
  oid: string
  mode: string
}

export interface GitTrackedUpstream {
  trackingRef: string
  remote: string
  remoteRef: string
  oid: string
  fetchUrl: string | null
  pushUrl: string | null
}

export interface GitStatusSnapshot {
  location: GitLocation
  revision: number
  objectFormat: 'sha1' | 'sha256'
  head: string | null
  headRef: string | null
  branch: string | null
  coreFileMode: boolean
  indexPath: string
  indexBytes: Buffer | null
  headFiles: Map<string, GitFileEntry>
  indexFiles: Map<string, GitFileEntry>
  workingFiles: Map<string, GitFileEntry>
  submoduleDirtyPaths: Set<string>
  staged: WorkspaceGitChange[]
  unstaged: WorkspaceGitChange[]
  raw: Buffer
}

interface PorcelainEntry {
  path: string
  x: string
  y: string
  headMode: string
  indexMode: string
  headOid: string
  indexOid: string
  submodule: string
  untracked: boolean
}

export async function readGitStatus(input: string): Promise<GitStatusSnapshot | null> {
  const location = await locateRepository(input)
  if (!location) return null
  const { rootPath } = location
  const [indexPathBytes, headBefore, headRefBefore] = await Promise.all([
    runGit(rootPath, ['rev-parse', '--git-path', 'index']),
    optionalGit(rootPath, ['rev-parse', '--verify', 'HEAD']),
    optionalGit(rootPath, ['symbolic-ref', '--quiet', 'HEAD'])
  ])
  const indexPath = resolveIndexPathFromOutput(rootPath, indexPathBytes)
  const indexBefore = await readOptionalFile(indexPath)
  const [statusBytes, branchBytes, formatBytes, coreFileModeBytes] = await Promise.all([
    runGit(rootPath, ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--no-renames']),
    optionalGit(rootPath, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
    runGit(rootPath, ['rev-parse', '--show-object-format']),
    optionalGit(rootPath, ['config', '--bool', '--get', 'core.filemode'])
  ])
  const [indexAfter, headAfter, headRefAfter] = await Promise.all([
    readOptionalFile(indexPath),
    optionalGit(rootPath, ['rev-parse', '--verify', 'HEAD']),
    optionalGit(rootPath, ['symbolic-ref', '--quiet', 'HEAD'])
  ])
  if (!sameBytes(indexBefore, indexAfter) || !sameBytes(headBefore, headAfter) || !sameBytes(headRefBefore, headRefAfter)) {
    throw new Error('Git changed while reading status. Refresh the changes and try again.')
  }
  const entries = parsePorcelain(statusBytes)
  const objectFormat = formatBytes.toString('ascii').trim()
  if (objectFormat !== 'sha1' && objectFormat !== 'sha256') throw new Error('This Git object format is not supported')
  const coreFileMode = coreFileModeBytes
    ? coreFileModeBytes.toString('ascii').trim() === 'true'
    : process.platform !== 'win32'
  const headFiles = new Map<string, GitFileEntry>(), indexFiles = new Map<string, GitFileEntry>()
  const workingFiles = new Map<string, GitFileEntry>()
  const submoduleDirtyPaths = new Set<string>()
  const staged: WorkspaceGitChange[] = [], unstaged: WorkspaceGitChange[] = []
  const stateHash = createHash('sha256').update(rootPath).update('\0').update(statusBytes)
    .update(headBefore ?? Buffer.alloc(0)).update(headRefBefore ?? Buffer.alloc(0))
    .update(objectFormat).update(indexBefore ?? Buffer.alloc(0))

  for (const entry of entries) {
    if (entry.headOid && !isZeroOid(entry.headOid)) headFiles.set(entry.path, { oid: entry.headOid, mode: entry.headMode })
    if (entry.indexOid && !isZeroOid(entry.indexOid)) indexFiles.set(entry.path, { oid: entry.indexOid, mode: entry.indexMode })

    const indexedMode = entry.indexMode || entry.headMode
    const isGitlink = indexedMode === '160000' || entry.headMode === '160000'
    const childDirty = isGitlink && submoduleHasUncommittedChanges(entry.submodule)
    if (childDirty) submoduleDirtyPaths.add(entry.path)
    let current: GitFileEntry | null
    if (isGitlink) {
      current = entry.y === 'D'
        ? null
        : await readWorkingGitlink(rootPath, entry.path) ?? (entry.indexOid && !isZeroOid(entry.indexOid)
          ? { oid: entry.indexOid, mode: entry.indexMode }
          : entry.headOid && !isZeroOid(entry.headOid) ? { oid: entry.headOid, mode: entry.headMode } : null)
    } else if (entry.y === 'D') {
      current = null
    } else if (entry.untracked || entry.y !== '.') {
      current = await readWorkingEntry(rootPath, entry.path, objectFormat, entry.indexMode, coreFileMode)
      if (!current && entry.untracked) current = await readWorkingGitlink(rootPath, entry.path)
    } else {
      current = entry.indexOid && !isZeroOid(entry.indexOid)
        ? { oid: entry.indexOid, mode: entry.indexMode }
        : null
    }
    if (current) workingFiles.set(entry.path, current)
    stateHash.update('\0').update(entry.path).update('\0')
      .update(current?.mode ?? 'deleted').update('\0').update(current?.oid ?? '')

    if (entry.untracked) {
      unstaged.push(makeChange(entry.path, null, current?.oid ?? null))
      continue
    }
    const head = entry.headOid && !isZeroOid(entry.headOid) ? entry.headOid : null
    const index = entry.indexOid && !isZeroOid(entry.indexOid) ? entry.indexOid : null
    if (entry.x !== '.' && (head !== index || entry.headMode !== entry.indexMode)) {
      staged.push(makeChange(entry.path, head, index))
    }
    if (entry.y !== '.' && (index !== (current?.oid ?? null) || entry.indexMode !== (current?.mode ?? ''))) {
      unstaged.push(makeChange(entry.path, index, current?.oid ?? null))
    } else if (childDirty && !unstaged.some((change) => change.path === entry.path)) {
      // Surface nested edits so they cannot be silently mistaken for a removed submodule.
      unstaged.push(makeChange(entry.path, index, current?.oid ?? index))
    }
  }

  const digest = stateHash.digest('hex')
  const revision = Number.parseInt(digest.slice(0, 13), 16)
  return {
    location, revision, objectFormat: objectFormat as 'sha1' | 'sha256',
    head: headBefore?.toString('ascii').trim() || null,
    headRef: headRefBefore?.toString('utf8').trim() || null,
    branch: branchBytes?.toString('utf8').trim() || null,
    coreFileMode,
    indexPath,
    indexBytes: indexBefore,
    headFiles, indexFiles, workingFiles, submoduleDirtyPaths,
    staged: sortChanges(staged), unstaged: sortChanges(unstaged), raw: statusBytes
  }
}

export async function gitStatus(input: string): Promise<{
  status: WorkspaceGitStatus
  upstream: GitTrackedUpstream | null
}> {
  const snapshot = await readGitStatus(input)
  if (!snapshot) {
    return { status: {
      rootPath: await canonicalDirectory(input), revision: -1, repository: false, branch: null, remote: null,
      head: null, staged: [], unstaged: [], commits: []
    }, upstream: null }
  }
  const { commits, upstream } = await readUnpublishedState(snapshot)
  const remote = upstream?.fetchUrl
    ? sanitizeRemoteUrl(upstream.fetchUrl)
    : await readRemote(snapshot.location.rootPath)
  return { status: {
    rootPath: snapshot.location.workspaceRoot,
    repoRootPath: snapshot.location.rootPath,
    revision: snapshot.revision,
    repository: true,
    branch: snapshot.branch,
    remote,
    head: snapshot.head,
    outgoing: Boolean(upstream?.pushUrl && upstream.remoteRef.startsWith('refs/heads/') && commits.length),
    staged: snapshot.staged,
    unstaged: snapshot.unstaged,
    commits
  }, upstream }
}

export async function requireStatus(input: string): Promise<GitStatusSnapshot> {
  const snapshot = await readGitStatus(input)
  if (!snapshot) throw new Error('The Git repository is no longer available')
  return snapshot
}

export function makeChange(path: string, before: string | null, after: string | null): WorkspaceGitChange {
  return {
    path,
    before,
    after,
    kind: before === null ? 'added' : after === null ? 'deleted' : 'modified'
  }
}

export function sameChange(left: WorkspaceGitChange, right: WorkspaceGitChange): boolean {
  return left.path === right.path && left.kind === right.kind && left.before === right.before && left.after === right.after
}

export function validateGitPath(rootPath: string, path: string): string {
  if (!path || path.includes('\0') || path.startsWith('/') || isAbsolute(path) ||
    sep === '\\' && path.includes('\\')) {
    throw new Error('Invalid path in Git status')
  }
  const segments = path.split('/')
  if (segments.some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid path in Git status')
  const absolute = resolve(rootPath, ...segments)
  const fromRoot = relative(rootPath, absolute)
  if (!fromRoot || fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new Error('The Git path escapes its repository')
  }
  return absolute
}

async function readWorkingEntry(
  rootPath: string,
  path: string,
  objectFormat: 'sha1' | 'sha256',
  indexMode: string,
  coreFileMode: boolean
): Promise<GitFileEntry | null> {
  const content = await readWorkingContents(rootPath, path, indexMode, coreFileMode)
  return content ? { oid: gitBlobOid(content.bytes, objectFormat), mode: content.mode } : null
}

export async function readWorkingContents(
  rootPath: string,
  path: string,
  indexMode: string,
  coreFileMode: boolean
): Promise<{ bytes: Buffer; mode: string } | null> {
  const absolute = validateGitPath(rootPath, path)
  const segments = path.split('/')
  let parent = rootPath
  for (const segment of segments.slice(0, -1)) {
    parent = resolve(parent, segment)
    try {
      if ((await lstat(parent)).isSymbolicLink()) throw new Error('Git paths through directory symlinks cannot be staged safely')
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  let details
  try { details = await lstat(absolute) }
  catch (error) { if (isMissing(error)) return null; throw error }

  let bytes: Buffer, mode: string
  if (details.isSymbolicLink()) {
    bytes = await readlink(absolute, { encoding: 'buffer' })
    mode = '120000'
  } else if (details.isFile()) {
    bytes = await readFile(absolute)
    const executable = coreFileMode && (details.mode & 0o111) !== 0
    mode = executable ? '100755' : '100644'
    if (!coreFileMode && indexMode === '100755') mode = '100755'
  } else {
    return null
  }

  return { bytes, mode }
}

export async function readWorkingGitlink(rootPath: string, path: string): Promise<GitFileEntry | null> {
  const absolute = validateGitPath(rootPath, path)
  let details
  try { details = await lstat(absolute) }
  catch (error) { if (isMissing(error)) return null; throw error }
  if (!details.isDirectory()) return null
  const location = await locateRepository(absolute)
  if (!location || location.rootPath !== absolute) return null
  const head = await optionalGit(location.rootPath, ['rev-parse', '--verify', 'HEAD'])
  const oid = head?.toString('ascii').trim()
  return oid ? { oid, mode: '160000' } : null
}

export async function assertGitlinkClean(rootPath: string, path: string, expectedOid?: string): Promise<void> {
  const absolute = validateGitPath(rootPath, path)
  const location = await locateRepository(absolute)
  if (!location || location.rootPath !== absolute) {
    throw new Error('This submodule is not initialized. Initialize it before staging the Git link.')
  }
  const [head, status] = await Promise.all([
    optionalGit(location.rootPath, ['rev-parse', '--verify', 'HEAD']),
    runGit(location.rootPath, ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--no-renames'])
  ])
  const oid = head?.toString('ascii').trim() || null
  if (!oid || expectedOid && oid !== expectedOid) {
    throw new Error('The submodule commit changed while you were reviewing it. Refresh the changes and try again.')
  }
  if (status.length) throw new Error('Commit or discard the submodule’s local changes before staging its Git link.')
}

function submoduleHasUncommittedChanges(value: string): boolean {
  // Porcelain v2 encodes submodule state as S<c><m><u>; m/u mean local edits.
  return value.startsWith('S') && (value[2] === 'M' || value[3] === 'U')
}

export function gitBlobOid(bytes: Buffer, objectFormat: 'sha1' | 'sha256'): string {
  return createHash(objectFormat).update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

function parsePorcelain(buffer: Buffer): PorcelainEntry[] {
  const records: Buffer[] = []
  for (let start = 0; start < buffer.length;) {
    const end = buffer.indexOf(0, start)
    const stop = end < 0 ? buffer.length : end
    if (stop > start) records.push(buffer.subarray(start, stop))
    start = stop + 1
  }
  const entries: PorcelainEntry[] = []
  for (const record of records) {
    const kind = record[0]
    if (kind === 0x75) throw new Error('Resolve existing Git conflicts before staging, unstaging, or committing')
    if (kind === 0x3f) {
      if (record[1] !== 0x20) throw new Error('Git returned an invalid status entry')
      entries.push({
        path: decodeGitPath(record.subarray(2)), x: '.', y: '?', headMode: '', indexMode: '',
        headOid: '', indexOid: '', submodule: 'N...', untracked: true
      })
      continue
    }
    if (kind !== 0x31) throw new Error('Git returned an unsupported status entry')
    const fields: string[] = []
    let offset = 0
    for (let index = 0; index < 8; index++) {
      const space = record.indexOf(0x20, offset)
      if (space < 0) throw new Error('Git returned a truncated status entry')
      fields.push(record.subarray(offset, space).toString('ascii'))
      offset = space + 1
    }
    const path = decodeGitPath(record.subarray(offset))
    const xy = fields[1]!
    if (xy.length !== 2) throw new Error('Git returned an invalid status code')
    entries.push({
      path, x: xy[0]!, y: xy[1]!, headMode: fields[3]!, indexMode: fields[4]!,
      headOid: fields[6]!, indexOid: fields[7]!, submodule: fields[2]!, untracked: false
    })
  }
  return entries
}

async function optionalGit(cwd: string, args: string[]): Promise<Buffer | null> {
  try { return await runGit(cwd, args) }
  catch (error) {
    if (error instanceof GitCommandError && (error.exitCode === 1
      || error.exitCode === 128 && args.includes('--verify') && /Needed a single revision|unknown revision/i.test(error.message))) return null
    throw error
  }
}

function resolveIndexPathFromOutput(rootPath: string, output: Buffer): string {
  const path = output.toString('utf8').replace(/[\r\n]+$/, '')
  if (!path || path.includes('\n') || path.includes('\r')) throw new Error('Git returned an invalid index path')
  return isAbsolute(path) ? path : resolve(rootPath, path)
}

export async function readOptionalFile(path: string): Promise<Buffer | null> {
  try { return await readFile(path) }
  catch (error) { if (isMissing(error)) return null; throw error }
}

async function readRemote(rootPath: string, preferred?: string): Promise<string | null> {
  const names = (await optionalGit(rootPath, ['remote']))?.toString('utf8').trim().split(/\r?\n/).filter(Boolean) ?? []
  const name = preferred
    ? names.includes(preferred) ? preferred : null
    : names.includes('origin') ? 'origin' : names[0]
  if (!name) return null
  const value = (await optionalGit(rootPath, ['remote', 'get-url', name]))?.toString('utf8').trim()
  if (!value) return null
  return sanitizeRemoteUrl(value)
}

async function readUnpublishedState(snapshot: GitStatusSnapshot): Promise<{
  commits: WorkspaceGitStatus['commits']
  upstream: GitTrackedUpstream | null
}> {
  if (!snapshot.head) return { commits: [], upstream: null }
  const upstream = snapshot.headRef
    ? await readTrackedUpstream(snapshot.location.rootPath, snapshot.headRef)
    : null
  const revision = upstream ? `${upstream.oid}..${snapshot.head}` : snapshot.head
  const ids = (await runGit(snapshot.location.rootPath, ['rev-list', '--first-parent', '--max-count=10', revision]))
    .toString('ascii').trim().split(/\r?\n/).filter(Boolean)
  const commits = []
  for (const oid of ids) {
    const bytes = await runGit(snapshot.location.rootPath, ['cat-file', 'commit', oid])
    const parsed = parseCommit(bytes, oid)
    commits.push({ oid, message: parsed.message, timestamp: parsed.timestamp })
  }
  return { commits, upstream }
}

export async function readTrackedUpstream(
  rootPath: string,
  headRef: string
): Promise<GitTrackedUpstream | null> {
  if (!headRef.startsWith('refs/heads/')) return null
  const output = (await runGit(rootPath, [
    'for-each-ref',
    '--format=%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)',
    '--count=1',
    headRef
  ])).toString('utf8').replace(/[\r\n]+$/, '')
  if (!output) return null
  const [trackingRef, remote, remoteRef, ...extra] = output.split('\0')
  if (extra.length || !trackingRef || !remote || !remoteRef ||
    [trackingRef, remote, remoteRef].some((value) => /[\r\n\0]/.test(value))) return null
  const oid = await optionalGit(rootPath, ['rev-parse', '--verify', `${trackingRef}^{commit}`])
  const value = oid?.toString('ascii').trim()
  if (!value) return null
  const [fetchUrl, pushUrl] = remote === '.' || remote.startsWith('-')
    ? [null, null]
    : await Promise.all([
      readSingleRemoteUrl(rootPath, remote),
      readSinglePushUrl(rootPath, remote)
    ])
  return { trackingRef, remote, remoteRef, oid: value, fetchUrl, pushUrl }
}

async function readSingleRemoteUrl(rootPath: string, remote: string): Promise<string | null> {
  const output = await optionalRemoteUrl(rootPath, ['remote', 'get-url', remote])
  if (!output) return null
  const value = output.toString('utf8').replace(/\r?\n$/, '')
  return value && !/[\r\n\0]/.test(value) ? value : null
}

async function readSinglePushUrl(rootPath: string, remote: string): Promise<string | null> {
  const output = await optionalRemoteUrl(rootPath, ['remote', 'get-url', '--push', '--all', remote])
  if (!output) return null
  const lines = output.toString('utf8').replace(/\r?\n$/, '').split(/\r?\n/)
  if (lines.length !== 1 || !lines[0] || /[\r\n\0]/.test(lines[0])) return null
  return lines[0]
}

async function optionalRemoteUrl(rootPath: string, args: string[]): Promise<Buffer | null> {
  try { return await runGit(rootPath, args) }
  catch (error) {
    if (error instanceof GitCommandError && error.exitCode === 2) return null
    throw error
  }
}

function sanitizeRemoteUrl(value: string): string {
  try {
    const url = new URL(value)
    if (url.username || url.password) { url.username = ''; url.password = '' }
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return value.replace(/^[^@/:]+:[^@/]*@/, '***@')
  }
}

export interface ParsedCommit {
  oid: string
  tree: string
  parents: string[]
  author: { name: string; email: string }
  timestamp: number
  message: string
}

export function parseCommit(bytes: Buffer, oid: string): ParsedCommit {
  const split = bytes.indexOf(Buffer.from('\n\n'))
  if (split < 0) throw new Error('Git returned a malformed commit object')
  const headers = bytes.subarray(0, split).toString('utf8').split('\n')
  const tree = headers.find((line) => line.startsWith('tree '))?.slice(5)
  const parents = headers.filter((line) => line.startsWith('parent ')).map((line) => line.slice(7))
  const author = headers.find((line) => line.startsWith('author '))?.slice(7)
  const match = author && /^(.*) <(.*)> (-?\d+) [+-]\d{4}$/.exec(author)
  if (!tree || !match) throw new Error('Git returned a malformed commit identity')
  return {
    oid, tree, parents,
    author: { name: match[1]!, email: match[2]! },
    timestamp: Number(match[3]),
    message: bytes.subarray(split + 2).toString('utf8')
  }
}

function sortChanges(changes: WorkspaceGitChange[]): WorkspaceGitChange[] {
  return changes.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
}

function isZeroOid(value: string): boolean { return value.length > 0 && /^0+$/.test(value) }
function isMissing(error: unknown): boolean { return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') }
function sameBytes(left: Buffer | null, right: Buffer | null): boolean {
  return left === null || right === null ? left === right : left.equals(right)
}
