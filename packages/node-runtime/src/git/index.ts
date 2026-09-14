import type {
  WorkspaceGitApi,
  WorkspaceGitAuthor,
  WorkspaceGitChange,
  WorkspaceGitDiff,
  WorkspaceGitHistoryApi,
  WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { createNodeGitHistory } from './history'
import { indexInfoRecord, updateIndexAtomically, updateIndexInfo, zeroOid } from './index-transaction'
import { canonicalDirectory, locateRepository, runGit, runPreparedGitTransaction } from './process'
import { createNodeGitPull } from './pull'
import {
  assertGitlinkClean,
  gitBlobOid,
  gitStatus,
  makeChange,
  readGitStatus,
  readWorkingGitlink,
  readWorkingContents,
  readTrackedUpstream,
  requireStatus,
  sameChange,
  validateGitPath,
  type GitStatusSnapshot,
  type GitTrackedUpstream
} from './status'

const BRANCH_PAGE_SIZE = 25
const MAX_DIFF_TEXT_BYTES = 2 * 1024 * 1024

export interface NodeWorkspaceGitService extends Required<Pick<WorkspaceGitApi,
  'status' | 'initialize' | 'stage' | 'unstage' | 'commit' | 'diff' | 'author' | 'push' |
  'preparePull' | 'pullDiff' | 'pullSnapshot' | 'applyPull' | 'dismissPull' |
  'branches' | 'openBranch'>> {
  history: WorkspaceGitHistoryApi
  createBranch(request: { rootPath: string; name: string }): Promise<void>
  cancel(): void
  localNative: true
}

interface LastStatus {
  revision: number
  head: string | null
  branch: string | null
  upstream?: GitTrackedUpstream | null
}

interface BranchView extends LastStatus {
  refs: Map<string, string>
}

export function createNodeWorkspaceGitService(): NodeWorkspaceGitService {
  let cachedAuthor: WorkspaceGitAuthor | null = null
  const lastStatus = new Map<string, LastStatus>()
  const branchViews = new Map<string, BranchView>()
  const history = createNodeGitHistory()
  let activeOperation: AbortController | null = null
  const operate = async <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    if (activeOperation) throw new Error('Wait for the current Git operation to finish')
    const operation = new AbortController()
    activeOperation = operation
    try { return await task(operation.signal) }
    finally { if (activeOperation === operation) activeOperation = null }
  }
  const invalidate = (rootPath: string): void => {
    lastStatus.delete(rootPath)
    branchViews.delete(rootPath)
  }
  const pull = createNodeGitPull({
    operate,
    reviewed: (rootPath) => lastStatus.get(rootPath),
    invalidate,
    updateHead,
    setAuthor: (author) => { cachedAuthor = { ...author } }
  })

  return {
    localNative: true,
    history,
    ...pull,

    async status(rootPath): Promise<WorkspaceGitStatus> {
      const { status, upstream } = await gitStatus(rootPath)
      if (!status.repository) {
        lastStatus.delete(status.rootPath)
        branchViews.delete(status.rootPath)
        cachedAuthor = null
        return status
      }
      const repoRootPath = status.repoRootPath!
      const [name, email] = await Promise.all([
        optionalConfig(repoRootPath, 'user.name'),
        optionalConfig(repoRootPath, 'user.email')
      ])
      cachedAuthor = name?.trim() && email?.trim() ? { name: name.trim(), email: email.trim() } : null
      lastStatus.set(status.rootPath, {
        revision: status.revision,
        head: status.head,
        branch: status.branch,
        upstream: upstream ? { ...upstream } : null
      })
      return status
    },

    async initialize(rootPath) {
      const existing = await locateRepository(rootPath)
      if (existing) return
      const directory = await canonicalDirectory(rootPath)
      await runGit(directory, ['init', '--quiet'])
      const initialized = await locateRepository(directory)
      if (!initialized || initialized.rootPath !== directory) {
        throw new Error('Git did not initialize at the active workspace root')
      }
      lastStatus.delete(directory)
      branchViews.delete(directory)
    },

    async stage({ rootPath, revision, changes }) {
      const snapshot = await requireStatus(rootPath)
      assertRevision(snapshot, revision)
      if (!changes.length) throw new Error('Select changes to stage')
      assertUniquePaths(changes.map(({ path }) => path))
      const records: Buffer[] = []
      const gitlinkChecks: Array<() => Promise<void>> = []
      for (const change of changes) {
        const latest = snapshot.unstaged.find((candidate) => candidate.path === change.path)
        if (!latest || !sameChange(latest, change)) {
          throw new Error('This file changed while you were reviewing it. Refresh the changes and try again.')
        }
        validateGitPath(snapshot.location.rootPath, change.path)
        if (snapshot.submoduleDirtyPaths.has(change.path)) {
          throw new Error('Commit or discard the submodule’s local changes before staging its Git link.')
        }
        if (change.after === null) {
          records.push(indexInfoRecord('0', zeroOid(snapshot.objectFormat), change.path))
          continue
        }
        const expected = snapshot.workingFiles.get(change.path)
        if (!expected) throw new Error('This file changed while you were reviewing it. Refresh the changes and try again.')
        if (expected.mode === '160000') {
          if (!snapshot.indexFiles.has(change.path) && !snapshot.headFiles.has(change.path)) {
            throw new Error('Adding an unregistered nested repository as a Git link is not supported.')
          }
          const gitlink = await readWorkingGitlink(snapshot.location.rootPath, change.path)
          if (!gitlink || gitlink.oid !== expected.oid || gitlink.mode !== '160000') {
            throw new Error('The submodule commit changed while you were reviewing it. Refresh the changes and try again.')
          }
          await assertGitlinkClean(snapshot.location.rootPath, change.path, expected.oid)
          gitlinkChecks.push(() => assertGitlinkClean(snapshot.location.rootPath, change.path, expected.oid))
          records.push(indexInfoRecord('160000', expected.oid, change.path))
          continue
        }
        const content = await readWorkingContents(
          snapshot.location.rootPath, change.path,
          snapshot.indexFiles.get(change.path)?.mode ?? '', snapshot.coreFileMode
        )
        if (!content || content.mode !== expected.mode || gitBlobOid(content.bytes, snapshot.objectFormat) !== change.after) {
          throw new Error('This file changed while you were reviewing it. Refresh the changes and try again.')
        }
        const written = (await runGit(snapshot.location.rootPath, ['hash-object', '-w', '--stdin'], content.bytes))
          .toString('ascii').trim()
        if (written !== change.after) throw new Error('Git stored a different version of the selected file')
        records.push(indexInfoRecord(content.mode, written, change.path))
      }
      await updateIndexAtomically(snapshot, (temporaryIndex) => updateIndexInfo(
        snapshot.location.rootPath, temporaryIndex, Buffer.concat(records)
      ), async () => {
        for (const check of gitlinkChecks) await check()
      })
    },

    async unstage({ rootPath, revision, paths }) {
      const snapshot = await requireStatus(rootPath)
      assertRevision(snapshot, revision)
      if (!paths.length) throw new Error('Select staged changes to unstage')
      assertUniquePaths(paths)
      const stagedPaths = new Set(snapshot.staged.map(({ path }) => path))
      for (const path of paths) {
        validateGitPath(snapshot.location.rootPath, path)
        if (!stagedPaths.has(path)) throw new Error('Git changed while you were reviewing staged files. Refresh and try again.')
      }
      await updateIndexAtomically(snapshot, async (temporaryIndex) => {
        if (snapshot.head) {
          await runGit(snapshot.location.rootPath,
            ['--literal-pathspecs', 'reset', '--quiet', 'HEAD', '--', ...paths],
            undefined, { GIT_INDEX_FILE: temporaryIndex })
        } else {
          await runGit(snapshot.location.rootPath,
            ['--literal-pathspecs', 'update-index', '--force-remove', '--', ...paths],
            undefined, { GIT_INDEX_FILE: temporaryIndex })
        }
      })
    },

    async commit({ rootPath, revision, message, author }) {
      const snapshot = await requireStatus(rootPath)
      assertRevision(snapshot, revision)
      if (!snapshot.staged.length) throw new Error('Stage changes before committing')
      validateCommit(message, author)
      const commitMessage = message.endsWith('\n') ? message : `${message}\n`
      const oid = await updateIndexAtomically(snapshot, async (temporaryIndex) => {
        const tree = (await runGit(snapshot.location.rootPath, ['write-tree'], undefined, { GIT_INDEX_FILE: temporaryIndex }))
          .toString('ascii').trim()
        const env = {
          GIT_AUTHOR_NAME: author.name,
          GIT_AUTHOR_EMAIL: author.email,
          GIT_COMMITTER_NAME: author.name,
          GIT_COMMITTER_EMAIL: author.email
        }
        const parents = snapshot.head ? ['-p', snapshot.head] : []
        return (await runGit(snapshot.location.rootPath,
          ['commit-tree', tree, ...parents], Buffer.from(commitMessage), env)).toString('ascii').trim()
      })
      await updateHead(snapshot, oid, `tylina: ${message.split(/\r?\n/, 1)[0]!.slice(0, 120)}`)
      cachedAuthor = { ...author }
    },

    async diff({ rootPath, change, area }): Promise<WorkspaceGitDiff> {
      const snapshot = await requireStatus(rootPath)
      const changes = area === 'staged' ? snapshot.staged : snapshot.unstaged
      const latest = changes.find((candidate) => candidate.path === change.path)
      if (!latest || !sameChange(latest, change)) {
        throw new Error('This file changed. Select it again to compare the latest version.')
      }
      if (snapshot.submoduleDirtyPaths.has(change.path)) {
        throw new Error('Commit or discard the submodule’s local changes before comparing its Git link.')
      }
      validateGitPath(snapshot.location.rootPath, change.path)
      const beforeFiles = area === 'staged' ? snapshot.headFiles : snapshot.indexFiles
      const afterFiles = area === 'staged' ? snapshot.indexFiles : snapshot.workingFiles
      const beforeEntry = beforeFiles.get(change.path)
      const afterEntry = afterFiles.get(change.path)
      return {
        path: change.path,
        before: await readBlobSide(snapshot, beforeEntry, change.path),
        after: area === 'unstaged' && afterEntry
          ? await readWorkingSide(snapshot, change.path, afterEntry)
          : await readBlobSide(snapshot, afterEntry, change.path)
      }
    },

    author() { return cachedAuthor ? { ...cachedAuthor } : null },

    push(rootPath) {
      return operate(async (signal) => {
        const snapshot = await requireStatus(rootPath)
        const key = snapshot.location.workspaceRoot
        const reviewed = lastStatus.get(key)
        assertStatusFresh(snapshot, reviewed)
        if (!snapshot.head || !snapshot.headRef?.startsWith('refs/heads/')) {
          throw new Error('Push requires a local branch with a tracked upstream')
        }
        const upstream = await readTrackedUpstream(snapshot.location.rootPath, snapshot.headRef)
        if (!samePushTarget(reviewed.upstream, upstream)) {
          throw new Error('The tracked upstream changed while you were reviewing it. Refresh and try again.')
        }
        if (!upstream || !upstream.pushUrl || upstream.remote === '.' || upstream.remote.startsWith('-') ||
          !upstream.remoteRef.startsWith('refs/heads/')) {
          throw new Error('Set one push destination for the tracked remote branch before pushing')
        }
        const unpublished = (await runGit(snapshot.location.rootPath, [
          'rev-list', '--max-count=1', `${upstream.oid}..${snapshot.head}`
        ])).toString('ascii').trim()
        if (!unpublished) throw new Error('No local commits are ready to push')

        await runGit(snapshot.location.rootPath, [
          `--config-env=remote.${upstream.remote}.mirror=TYLINA_GIT_REMOTE_MIRROR`,
          '-c', 'push.pushOption=',
          'push',
          '--porcelain',
          '--no-verify',
          '--no-force',
          '--no-mirror',
          '--no-tags',
          '--no-follow-tags',
          '--no-prune',
          '--no-signed',
          '--recurse-submodules=no',
          upstream.remote,
          `${snapshot.headRef}:${upstream.remoteRef}`
        ], undefined, { TYLINA_GIT_REMOTE_MIRROR: 'false' }, signal)
        invalidate(key)
      })
    },

    cancel() {
      activeOperation?.abort()
    },

    async branches(rootPath, page) {
      if (!Number.isSafeInteger(page) || page < 1) throw new Error('Choose a valid branch page')
      const snapshot = await requireStatus(rootPath)
      assertStatusFresh(snapshot, lastStatus.get(snapshot.location.workspaceRoot))
      const refs = await readLocalBranches(snapshot.location.rootPath)
      const view: BranchView = { revision: snapshot.revision, head: snapshot.head, branch: snapshot.branch, refs }
      const previous = branchViews.get(snapshot.location.workspaceRoot)
      if (page > 1 && previous && !sameRefs(previous.refs, refs)) {
        throw new Error('Git branches changed while you were browsing. Refresh the branch list and try again.')
      }
      branchViews.set(snapshot.location.workspaceRoot, view)
      const start = (page - 1) * BRANCH_PAGE_SIZE
      const allNames = [...refs.keys()]
      return { names: allNames.slice(start, start + BRANCH_PAGE_SIZE), more: allNames.length > start + BRANCH_PAGE_SIZE }
    },

    async openBranch(rootPath, branch) {
      const snapshot = await requireStatus(rootPath)
      const key = snapshot.location.workspaceRoot
      const view = branchViews.get(key)
      assertClean(snapshot)
      assertStatusFresh(snapshot, view)
      if (!view) throw new Error('Refresh the branch list before switching branches')
      const listedOid = view.refs.get(branch)
      if (!listedOid) throw new Error('The selected local branch is no longer available. Refresh the branch list.')
      await validateBranchName(snapshot.location.rootPath, branch)
      const currentRefs = await readLocalBranches(snapshot.location.rootPath)
      if (!sameRefs(view.refs, currentRefs) || currentRefs.get(branch) !== listedOid) {
        throw new Error('Git branches changed while you were browsing. Refresh the branch list and try again.')
      }
      if (branch === snapshot.branch) return
      await runGit(snapshot.location.rootPath, ['switch', '--no-overwrite-ignore', branch])
      lastStatus.delete(key)
      branchViews.delete(key)
    },

    async createBranch({ rootPath, name }) {
      const snapshot = await requireStatus(rootPath)
      const key = snapshot.location.workspaceRoot
      assertClean(snapshot)
      assertStatusFresh(snapshot, lastStatus.get(key))
      if (!snapshot.head) throw new Error('Create the first commit before creating a branch')
      await validateBranchName(snapshot.location.rootPath, name)
      await runGit(snapshot.location.rootPath, [
        'switch', '--no-overwrite-ignore', '--create', name, snapshot.head
      ])
      lastStatus.delete(key)
      branchViews.delete(key)
    }
  }
}

async function readBlobSide(snapshot: GitStatusSnapshot, entry: { oid: string; mode: string } | undefined, path: string) {
  if (!entry) return null
  if (entry.mode === '160000') return { text: null, size: 0 }
  const type = (await runGit(snapshot.location.rootPath, ['cat-file', '-t', entry.oid])).toString('ascii').trim()
  if (type !== 'blob') return { text: null, size: 0 }
  const size = Number((await runGit(snapshot.location.rootPath, ['cat-file', '-s', entry.oid])).toString('ascii').trim())
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Git returned an invalid blob size')
  if (size > MAX_DIFF_TEXT_BYTES) return { text: null, size }
  const bytes = await runGit(snapshot.location.rootPath, ['cat-file', 'blob', entry.oid])
  if (bytes.length !== size) throw new Error('Git returned a truncated blob')
  return { text: decodeEditableUtf8Text(bytes, path), size }
}

async function readWorkingSide(snapshot: GitStatusSnapshot, path: string, expected: { oid: string; mode: string }) {
  if (expected.mode === '160000') {
    const content = await readWorkingGitlink(snapshot.location.rootPath, path)
    if (!content || content.oid !== expected.oid) {
      throw new Error('The submodule commit changed. Select it again to compare the latest version.')
    }
    return { text: null, size: 0 }
  }
  const content = await readWorkingContents(
    snapshot.location.rootPath, path,
    snapshot.indexFiles.get(path)?.mode ?? '', snapshot.coreFileMode
  )
  if (!content || content.mode !== expected.mode || gitBlobOid(content.bytes, snapshot.objectFormat) !== expected.oid) {
    throw new Error('This file changed. Select it again to compare the latest version.')
  }
  return { text: decodeEditableUtf8Text(content.bytes, path), size: content.bytes.length }
}

function assertRevision(snapshot: GitStatusSnapshot, revision: number): void {
  if (!Number.isSafeInteger(revision) || revision !== snapshot.revision) {
    throw new Error('Git changed while you were reviewing it. Refresh the changes and try again.')
  }
}

function assertStatusFresh(snapshot: GitStatusSnapshot, expected: LastStatus | BranchView | undefined): asserts expected is LastStatus | BranchView {
  if (!expected || snapshot.revision !== expected.revision || snapshot.head !== expected.head || snapshot.branch !== expected.branch) {
    throw new Error('Git changed while you were reviewing it. Refresh and try again.')
  }
}

function assertClean(snapshot: GitStatusSnapshot): void {
  if (!snapshot.head) throw new Error('Create the first commit before switching branches')
  if (snapshot.staged.length || snapshot.unstaged.length) {
    throw new Error('Commit your changes before switching branches. Your files were preserved.')
  }
}

function assertUniquePaths(paths: string[]): void {
  if (new Set(paths).size !== paths.length) throw new Error('A Git change was selected more than once')
}

function validateCommit(message: string, author: WorkspaceGitAuthor): void {
  if (typeof message !== 'string' || !message.trim() || message.includes('\0')) throw new Error('Write a commit message')
  for (const value of [author.name, author.email]) {
    if (typeof value !== 'string' || !value.trim() || /[\r\n\0<>]/.test(value)) {
      throw new Error('Use an author name and email without line breaks or angle brackets')
    }
  }
}

async function optionalConfig(rootPath: string, key: string): Promise<string | null> {
  try { return (await runGit(rootPath, ['config', '--get', key])).toString('utf8') }
  catch (error) {
    if (error && typeof error === 'object' && 'exitCode' in error && error.exitCode === 1) return null
    throw error
  }
}

async function readLocalBranches(rootPath: string): Promise<Map<string, string>> {
  const output = await runGit(rootPath, ['for-each-ref', '--format=%(refname:short)%00%(objectname)', 'refs/heads'])
  const refs = new Map<string, string>()
  for (const line of output.toString('utf8').split(/\r?\n/).filter(Boolean)) {
    const separator = line.indexOf('\0')
    if (separator < 1) throw new Error('Git returned a malformed branch reference')
    refs.set(line.slice(0, separator), line.slice(separator + 1))
  }
  return refs
}

function sameRefs(left: Map<string, string>, right: Map<string, string>): boolean {
  if (left.size !== right.size) return false
  for (const [name, oid] of left) if (right.get(name) !== oid) return false
  return true
}

function samePushTarget(
  expected: LastStatus['upstream'],
  current: GitTrackedUpstream | null
): boolean {
  if (!expected || !current) return expected === null && current === null
  return expected.remote === current.remote && expected.remoteRef === current.remoteRef &&
    expected.oid === current.oid && expected.pushUrl === current.pushUrl
}

async function validateBranchName(rootPath: string, name: string): Promise<void> {
  if (!name || name.startsWith('-') || name.includes('\0')) throw new Error('Enter a valid local branch name')
  const checked = (await runGit(rootPath, ['check-ref-format', '--branch', name])).toString('utf8').trim()
  if (checked !== name) throw new Error('Enter a valid local branch name')
}

async function updateHead(
  snapshot: GitStatusSnapshot,
  nextOid: string,
  message: string,
  validate?: () => Promise<void>,
  verify?: { ref: string; oid: string }
): Promise<void> {
  const rootPath = snapshot.location.rootPath
  let transaction: string
  if (!snapshot.headRef) {
    if (!snapshot.head) throw new Error('Git HEAD changed while the commit was being prepared')
    transaction = `start\noption no-deref\nupdate HEAD ${nextOid} ${snapshot.head}\n`
  } else if (!snapshot.headRef.startsWith('refs/heads/') || /[\r\n\0]/.test(snapshot.headRef)) {
    throw new Error('Commits require HEAD to point to a local branch')
  } else {
    transaction = `start\nupdate ${snapshot.headRef} ${nextOid} ${snapshot.head ?? zeroOid(snapshot.objectFormat)}\n`
  }
  if (verify) {
    if (!verify.ref.startsWith('refs/') || /[\s\0]/.test(verify.ref) ||
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(verify.oid)) {
      throw new Error('Git returned an invalid reference verification target')
    }
    transaction += `verify ${verify.ref} ${verify.oid}\n`
  }
  await runPreparedGitTransaction(rootPath, ['update-ref', '-m', message, '--stdin'], transaction, async () => {
    const [head, headRef] = await Promise.all([
      optionalGit(rootPath, ['rev-parse', '--verify', 'HEAD']),
      optionalGit(rootPath, ['symbolic-ref', '--quiet', 'HEAD'])
    ])
    if ((head?.toString('ascii').trim() || null) !== snapshot.head
      || (headRef?.toString('utf8').trim() || null) !== snapshot.headRef) {
      throw new Error('Git branch or HEAD changed while the commit was being prepared. Refresh and try again.')
    }
    await validate?.()
  })
}

async function optionalGit(rootPath: string, args: string[]): Promise<Buffer | null> {
  try { return await runGit(rootPath, args) }
  catch (error) {
    if (error instanceof Error && 'exitCode' in error && error.exitCode === 1) return null
    if (error instanceof Error && 'exitCode' in error && error.exitCode === 128
      && /Needed a single revision|unknown revision/i.test(error.message)) return null
    throw error
  }
}
