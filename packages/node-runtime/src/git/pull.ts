import { randomUUID } from 'node:crypto'
import { mkdir, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  WorkspaceGitApi,
  WorkspaceGitAuthor,
  WorkspaceGitMergeChoice,
  WorkspaceGitPullSnapshot,
  WorkspaceGitPullPreview
} from '@tylina/editor-host/workspace-git'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import {
  diffTrees,
  materializeSnapshotComparison,
  readCommit,
  readDiffSide,
  readTree,
  scopeGitTreeToWorkspace,
  workspaceGitPrefix
} from './history'
import { indexInfoRecord, updateIndexInfo } from './index-transaction'
import { canonicalDirectory, decodeGitPath, GitCommandError, runGit } from './process'
import {
  readTrackedUpstream,
  requireStatus,
  validateGitPath,
  type GitFileEntry,
  type GitStatusSnapshot,
  type GitTrackedUpstream
} from './status'

const MAX_MANUAL_MERGE_BYTES = 2 * 1024 * 1024

export interface NativeGitReviewedStatus {
  revision: number
  head: string | null
  branch: string | null
  upstream?: GitTrackedUpstream | null
}

interface NativeGitPullContext {
  operate<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T>
  reviewed(rootPath: string): NativeGitReviewedStatus | undefined
  invalidate(rootPath: string): void
  updateHead(
    snapshot: GitStatusSnapshot,
    nextOid: string,
    message: string,
    validate: () => Promise<void>,
    verify: { ref: string; oid: string }
  ): Promise<void>
  setAuthor(author: WorkspaceGitAuthor): void
}

interface MergeStage {
  path: string
  mode: string
  oid: string
  stage: 1 | 2 | 3
}

interface MergeResult {
  treeOid: string
  stages: MergeStage[]
  messagePaths: string[][]
}

interface ConflictFile {
  path: string
  entry: GitFileEntry
}

interface NativePullConflict {
  path: string
  kind: WorkspaceGitPullPreview['conflicts'][number]['kind']
  base: ConflictFile[]
  local: ConflictFile[]
  remote: ConflictFile[]
  affectedRoots: string[]
  suggestion?: string
}

interface PreparedPull {
  id: string
  rootPath: string
  repoRootPath: string
  indexPath: string
  revision: number
  branch: string
  headRef: string
  localHead: string
  remoteHead: string
  upstream: GitTrackedUpstream
  mergeCommit: boolean
  localTree: Map<string, GitFileEntry>
  resultTree: Map<string, GitFileEntry>
  resultTreeOid: string
  conflicts: NativePullConflict[]
  changes: WorkspaceGitPullPreview['changes']
}

export function createNodeGitPull(context: NativeGitPullContext): Required<Pick<WorkspaceGitApi,
  'preparePull' | 'pullDiff' | 'pullSnapshot' | 'applyPull' | 'dismissPull'>> {
  let prepared: PreparedPull | null = null

  const requirePlan = async (id: string, rootPath: string): Promise<PreparedPull> => {
    const canonical = await canonicalDirectory(rootPath)
    if (!prepared || prepared.id !== id || prepared.rootPath !== canonical) {
      throw new Error('This pull preview expired. Fetch the remote changes again.')
    }
    return prepared
  }

  return {
    preparePull(rootPath) {
      prepared = null
      return context.operate(async (signal): Promise<WorkspaceGitPullPreview | null> => {
        const snapshot = await requireStatus(rootPath)
        const key = snapshot.location.workspaceRoot
        const reviewed = context.reviewed(key)
        assertReviewedSnapshot(snapshot, reviewed)
        assertPullableSnapshot(snapshot)
        const upstream = await readTrackedUpstream(snapshot.location.rootPath, snapshot.headRef!)
        if (!sameReviewedUpstream(reviewed!.upstream, upstream)) {
          throw new Error('The tracked upstream changed while you were reviewing it. Refresh and try again.')
        }
        assertPullTarget(upstream)

        try {
          await runGit(snapshot.location.rootPath, [
            'fetch', '--quiet', '--no-tags', '--no-prune', '--no-prune-tags', '--no-prefetch',
            '--no-set-upstream', '--no-write-fetch-head', '--no-recurse-submodules',
            '--no-auto-maintenance', '--no-write-commit-graph',
            upstream.remote, `+${upstream.remoteRef}:${upstream.trackingRef}`
          ], undefined, {}, signal)
        } finally {
          context.invalidate(key)
        }
        signal.throwIfAborted()

        const fetched = await readTrackedUpstream(snapshot.location.rootPath, snapshot.headRef!)
        if (!fetched || !sameFetchConfiguration(upstream, fetched)) {
          throw new Error('The tracked upstream changed while fetching. Refresh and review the new target.')
        }
        const current = await requireStatus(rootPath)
        assertSameSnapshot(snapshot, current)
        assertPullableSnapshot(current)
        if (fetched.oid === snapshot.head || await isAncestor(snapshot.location.rootPath, fetched.oid, snapshot.head!)) {
          return null
        }

        const mergeCommit = !await isAncestor(snapshot.location.rootPath, snapshot.head!, fetched.oid)
        const [localCommit, remoteCommit] = await Promise.all([
          readCommit(snapshot.location.rootPath, snapshot.head!),
          readCommit(snapshot.location.rootPath, fetched.oid)
        ])
        const [localTree, remoteTree] = await Promise.all([
          readTree(snapshot.location.rootPath, localCommit.tree),
          readTree(snapshot.location.rootPath, remoteCommit.tree)
        ])
        let resultTree = remoteTree
        let resultTreeOid = remoteCommit.tree
        let conflicts: NativePullConflict[] = []
        if (mergeCommit) {
          const baseOid = await mergeBase(snapshot.location.rootPath, snapshot.head!, fetched.oid)
          const baseCommit = await readCommit(snapshot.location.rootPath, baseOid)
          const baseTree = await readTree(snapshot.location.rootPath, baseCommit.tree)
          const merge = await mergeTrees(snapshot.location.rootPath, snapshot.head!, fetched.oid, signal)
          resultTreeOid = merge.treeOid
          resultTree = await readTree(snapshot.location.rootPath, merge.treeOid)
          const suggestionTree = merge.stages.length
            ? await mergeTrees(snapshot.location.rootPath, snapshot.head!, fetched.oid, signal, 'ours')
              .then((suggestion) => readTree(snapshot.location.rootPath, suggestion.treeOid))
            : resultTree
          conflicts = await describeConflicts(
            snapshot.location.rootPath,
            merge,
            { base: baseTree, local: localTree, remote: remoteTree },
            suggestionTree
          )
          assertNoConflictGitlinks(conflicts)
        }
        const changes = diffTrees(localTree, resultTree)
          .filter((change) => !conflicts.some((conflict) => affects(conflict, change.path)))
        assertNoChangedGitlinks(localTree, resultTree)
        await assertNoIgnoredObstructions(snapshot.location.rootPath, diffTrees(localTree, resultTree))
        signal.throwIfAborted()
        const plan: PreparedPull = {
          id: randomUUID(),
          rootPath: key,
          repoRootPath: snapshot.location.rootPath,
          indexPath: snapshot.indexPath,
          revision: snapshot.revision,
          branch: snapshot.branch!,
          headRef: snapshot.headRef!,
          localHead: snapshot.head!,
          remoteHead: fetched.oid,
          upstream: fetched,
          mergeCommit,
          localTree,
          resultTree,
          resultTreeOid,
          conflicts,
          changes
        }
        prepared = plan
        return preview(plan)
      })
    },

    async pullDiff({ id, rootPath, path, side = 'remote' }) {
      const plan = await requirePlan(id, rootPath)
      validateGitPath(plan.repoRootPath, path)
      const conflict = plan.conflicts.find((candidate) => candidate.path === path ||
        [...candidate.base, ...candidate.local, ...candidate.remote].some((file) => file.path === path))
      const change = plan.changes.find((candidate) => candidate.path === path)
      if (!conflict && !change) throw new Error('This file is not part of the pull preview')
      const after = conflict
        ? conflict[side].find((file) => file.path === path)?.entry
        : plan.resultTree.get(path)
      return {
        path,
        before: await readDiffSide(plan.repoRootPath, plan.localTree.get(path), path),
        after: await readDiffSide(plan.repoRootPath, after, path),
        ...(conflict?.path === path && conflict.suggestion !== undefined
          ? { suggestion: conflict.suggestion }
          : {})
      }
    },

    async pullSnapshot({ id, rootPath }): Promise<WorkspaceGitPullSnapshot> {
      const plan = await requirePlan(id, rootPath)
      const location = { workspaceRoot: plan.rootPath, rootPath: plan.repoRootPath }
      const comparison = await materializeSnapshotComparison({
        rootPath: plan.repoRootPath,
        beforeOid: plan.localHead,
        before: scopeGitTreeToWorkspace(location, plan.localTree),
        afterOid: plan.resultTreeOid,
        after: scopeGitTreeToWorkspace(location, plan.resultTree)
      })
      return { comparison, repositoryPathPrefix: workspaceGitPrefix(location) }
    },

    applyPull(request) {
      return context.operate(async (signal) => {
        const plan = await requirePlan(request.id, request.rootPath)
        let snapshot = await requireStatus(plan.rootPath)
        assertPlanFresh(plan, snapshot)
        await assertFetchedTarget(plan)
        const resolved = await resolveTree(plan, request.choices, signal)
        assertNoChangedGitlinks(plan.localTree, resolved.files)
        await assertNoIgnoredObstructions(plan.repoRootPath, diffTrees(plan.localTree, resolved.files))
        let target = plan.remoteHead
        if (plan.mergeCommit) {
          validateAuthor(request.author)
          const message = `Merge remote-tracking branch '${plan.upstream.remote}/${plan.upstream.remoteRef.slice('refs/heads/'.length)}'\n`
          target = (await runGit(plan.repoRootPath, [
            'commit-tree', resolved.treeOid, '-p', plan.localHead, '-p', plan.remoteHead
          ], Buffer.from(message), {
            GIT_AUTHOR_NAME: request.author.name,
            GIT_AUTHOR_EMAIL: request.author.email,
            GIT_COMMITTER_NAME: request.author.name,
            GIT_COMMITTER_EMAIL: request.author.email
          }, signal)).toString('ascii').trim()
        }
        signal.throwIfAborted()
        snapshot = await requireStatus(plan.rootPath)
        assertPlanFresh(plan, snapshot)
        await assertFetchedTarget(plan)
        await context.updateHead(snapshot, target, `tylina: pull ${plan.upstream.remoteRef}`, async () => {
          const latest = await requireStatus(plan.rootPath)
          assertPlanFresh(plan, latest)
          await assertFetchedTarget(plan)
          await assertNoIgnoredObstructions(plan.repoRootPath, diffTrees(plan.localTree, resolved.files))
          await runGit(plan.repoRootPath, ['update-index', '--refresh'])
          await runGit(plan.repoRootPath, ['read-tree', '-m', '-u', plan.localHead, target])
        }, { ref: plan.upstream.trackingRef, oid: plan.remoteHead })
        if (plan.mergeCommit) context.setAuthor(request.author)
        prepared = null
        context.invalidate(plan.rootPath)
      })
    },

    dismissPull({ id }) {
      if (prepared?.id === id) prepared = null
    }
  }
}

function preview(plan: PreparedPull): WorkspaceGitPullPreview {
  return {
    id: plan.id,
    rootPath: plan.rootPath,
    remoteCommit: plan.remoteHead,
    mergeCommit: plan.mergeCommit,
    changes: plan.changes,
    conflicts: plan.conflicts.map((conflict) => ({
      path: conflict.path,
      kind: conflict.kind,
      base: conflict.base.map((file) => file.path),
      local: conflict.local.map((file) => file.path),
      remote: conflict.remote.map((file) => file.path)
    }))
  }
}

function assertReviewedSnapshot(
  snapshot: GitStatusSnapshot,
  reviewed: NativeGitReviewedStatus | undefined
): asserts reviewed is NativeGitReviewedStatus {
  if (!reviewed || snapshot.revision !== reviewed.revision || snapshot.head !== reviewed.head ||
    snapshot.branch !== reviewed.branch) {
    throw new Error('Git changed while you were reviewing it. Refresh and try again.')
  }
}

function assertSameSnapshot(expected: GitStatusSnapshot, current: GitStatusSnapshot): void {
  if (expected.revision !== current.revision || expected.head !== current.head ||
    expected.headRef !== current.headRef || expected.branch !== current.branch) {
    throw new Error('Your files or Git branch changed while fetching. Nothing was applied; refresh and try again.')
  }
}

function assertPlanFresh(plan: PreparedPull, snapshot: GitStatusSnapshot): void {
  if (snapshot.location.workspaceRoot !== plan.rootPath || snapshot.location.rootPath !== plan.repoRootPath ||
    snapshot.revision !== plan.revision || snapshot.head !== plan.localHead ||
    snapshot.headRef !== plan.headRef || snapshot.branch !== plan.branch ||
    snapshot.staged.length || snapshot.unstaged.length) {
    throw new Error('Your files or Git branch changed after this preview. Nothing was replaced; fetch again.')
  }
}

function assertPullableSnapshot(snapshot: GitStatusSnapshot): void {
  if (!snapshot.head || !snapshot.headRef?.startsWith('refs/heads/') || !snapshot.branch) {
    throw new Error('Pull requires a local branch with a tracked upstream')
  }
  if (snapshot.staged.length || snapshot.unstaged.length) {
    throw new Error('Commit your staged and working changes before pulling. Your files and index were preserved.')
  }
}

function assertPullTarget(upstream: GitTrackedUpstream | null): asserts upstream is GitTrackedUpstream {
  if (!upstream || !upstream.fetchUrl || upstream.remote === '.' || upstream.remote.startsWith('-') ||
    !upstream.remoteRef.startsWith('refs/heads/') || !upstream.trackingRef.startsWith('refs/remotes/')) {
    throw new Error('Set a tracked remote branch before pulling')
  }
}

function sameReviewedUpstream(
  expected: GitTrackedUpstream | null | undefined,
  current: GitTrackedUpstream | null
): boolean {
  if (!expected || !current) return expected === null && current === null
  return sameFetchConfiguration(expected, current) && expected.oid === current.oid &&
    expected.pushUrl === current.pushUrl
}

function sameFetchConfiguration(left: GitTrackedUpstream, right: GitTrackedUpstream): boolean {
  return left.remote === right.remote && left.remoteRef === right.remoteRef &&
    left.trackingRef === right.trackingRef && left.fetchUrl === right.fetchUrl
}

async function assertFetchedTarget(plan: PreparedPull): Promise<void> {
  const current = await readTrackedUpstream(plan.repoRootPath, plan.headRef)
  if (!current || !sameFetchConfiguration(plan.upstream, current) || current.oid !== plan.remoteHead) {
    throw new Error('The tracked upstream changed after this preview. Nothing was applied; fetch again.')
  }
}

async function isAncestor(rootPath: string, ancestor: string, descendant: string): Promise<boolean> {
  try {
    await runGit(rootPath, ['merge-base', '--is-ancestor', ancestor, descendant])
    return true
  } catch (error) {
    if (error instanceof GitCommandError && error.exitCode === 1) return false
    throw error
  }
}

async function mergeBase(rootPath: string, local: string, remote: string): Promise<string> {
  try {
    const oids = (await runGit(rootPath, ['merge-base', '--all', local, remote]))
      .toString('ascii').trim().split(/\r?\n/).filter(Boolean)
    if (oids.length > 1) {
      throw new Error('This branch has multiple merge bases. Merge it with Git before pulling here.')
    }
    if (oids.length !== 1 || !isOid(oids[0]!)) throw new Error('Git did not return a valid merge base')
    return oids[0]!
  } catch (error) {
    if (error instanceof GitCommandError && error.exitCode === 1) {
      throw new Error('The local and remote branches do not share history. Merge them with Git before pulling here.')
    }
    throw error
  }
}

async function mergeTrees(
  rootPath: string,
  local: string,
  remote: string,
  signal: AbortSignal,
  favor?: 'ours'
): Promise<MergeResult> {
  const output = await runGit(rootPath, [
    'merge-tree', '--write-tree', '--messages', '-z', ...(favor ? [`-X${favor}`] : []), '--stdin'
  ], Buffer.from(`${local} ${remote}\n`), {}, signal)
  return parseMergeTree(rootPath, output)
}

function parseMergeTree(rootPath: string, output: Buffer): MergeResult {
  const tokens = splitNull(output)
  let cursor = 0
  const clean = ascii(tokens[cursor++])
  const treeOid = ascii(tokens[cursor++])
  if ((clean !== '0' && clean !== '1') || !isOid(treeOid)) {
    throw new Error('Git returned an invalid merge result')
  }
  const stages: MergeStage[] = []
  while (cursor < tokens.length && tokens[cursor]!.length) {
    const record = tokens[cursor++]!
    const tab = record.indexOf(0x09)
    if (tab < 0) throw new Error('Git returned an invalid merge conflict entry')
    const [mode, oid, stageText, ...extra] = record.subarray(0, tab).toString('ascii').split(' ')
    const stage = Number(stageText)
    const path = decodeGitPath(record.subarray(tab + 1))
    if (extra.length || !/^\d{6}$/.test(mode ?? '') || !isOid(oid ?? '') ||
      (stage !== 1 && stage !== 2 && stage !== 3)) {
      throw new Error('Git returned an invalid merge conflict entry')
    }
    validateGitPath(rootPath, path)
    stages.push({ path, mode: mode!, oid: oid!, stage })
  }
  if (cursor >= tokens.length) throw new Error('Git returned a truncated merge result')
  cursor++
  const messagePaths: string[][] = []
  while (cursor < tokens.length && tokens[cursor]!.length) {
    const count = Number(ascii(tokens[cursor++]!))
    if (!Number.isSafeInteger(count) || count < 1 || count > 100_000 || cursor + count + 2 > tokens.length) {
      throw new Error('Git returned an invalid merge message')
    }
    const paths = tokens.slice(cursor, cursor + count).map((token) => {
      const path = decodeGitPath(token)
      validateGitPath(rootPath, path)
      return path
    })
    cursor += count + 2
    messagePaths.push(paths)
  }
  if (clean === '1' && stages.length) throw new Error('Git returned conflicts for a clean merge')
  if (clean === '0' && !stages.length) throw new Error('Git did not identify the conflicting files')
  return { treeOid, stages, messagePaths }
}

async function describeConflicts(
  rootPath: string,
  merge: MergeResult,
  trees: Record<'base' | 'local' | 'remote', Map<string, GitFileEntry>>,
  suggestionTree: Map<string, GitFileEntry>
): Promise<NativePullConflict[]> {
  if (!merge.stages.length) return []
  const stagePaths = new Set(merge.stages.map((stage) => stage.path))
  const groups = merge.messagePaths
    .filter((paths) => paths.some((path) => stagePaths.has(path)))
    .map((paths) => new Set(paths))
  for (const path of stagePaths) if (!groups.some((group) => group.has(path))) groups.push(new Set([path]))
  mergeOverlapping(groups)

  const conflicts: NativePullConflict[] = []
  for (const rawGroup of groups) {
    const stages = merge.stages.filter((stage) => rawGroup.has(stage.path))
    const logical = new Set([...rawGroup].filter((path) => isKnownTreeRoot(trees, path)))
    for (const stage of stages) {
      const side = stage.stage === 1 ? 'base' : stage.stage === 2 ? 'local' : 'remote'
      const mapped = mapStagePath(trees[side], stage)
      if (mapped) logical.add(mapped)
    }
    if (!logical.size) throw new Error('Git returned a conflict that cannot be mapped to the reviewed trees')
    const logicalPaths = [...logical].sort(comparePaths)
    const fileDirectoryRoots = logicalPaths.filter((path) =>
      Object.values(trees).some((tree) => tree.has(path)) &&
      Object.values(trees).some((tree) => [...tree.keys()].some((candidate) => within(path, candidate) && candidate !== path)))
      .filter((path, index, paths) => !paths.some((other, otherIndex) => otherIndex !== index && within(other, path)))
    const roots = fileDirectoryRoots.length ? fileDirectoryRoots : logicalPaths
    const base = conflictFiles(trees.base, roots, stages.filter((stage) => stage.stage === 1))
    const local = conflictFiles(trees.local, roots, stages.filter((stage) => stage.stage === 2))
    const remote = conflictFiles(trees.remote, roots, stages.filter((stage) => stage.stage === 3))
    const path = roots[0]!
    let kind: NativePullConflict['kind']
    if (fileDirectoryRoots.length) kind = 'file-directory'
    else if (roots.length > 1) kind = 'rename'
    else if (!local.length || !remote.length) kind = 'delete-modify'
    else kind = await filesAreText(rootPath, [...base, ...local, ...remote]) ? 'content' : 'binary'
    const conflict: NativePullConflict = {
      path,
      kind,
      base,
      local,
      remote,
      affectedRoots: [...new Set([...rawGroup, ...roots])]
    }
    if (kind === 'content') {
      const suggestion = await readDiffSide(rootPath, suggestionTree.get(path), path)
      if (suggestion?.text !== null && suggestion?.text !== undefined) conflict.suggestion = suggestion.text
    }
    conflicts.push(conflict)
  }
  return conflicts.sort((left, right) => comparePaths(left.path, right.path))
}

function conflictFiles(
  tree: Map<string, GitFileEntry>,
  roots: string[],
  stages: MergeStage[]
): ConflictFile[] {
  const files = new Map<string, GitFileEntry>()
  for (const [path, entry] of tree) if (roots.some((root) => within(root, path))) files.set(path, entry)
  for (const stage of stages) {
    const path = mapStagePath(tree, stage)
    if (path) files.set(path, { mode: stage.mode, oid: stage.oid })
  }
  return [...files].sort(([left], [right]) => comparePaths(left, right))
    .map(([path, entry]) => ({ path, entry }))
}

function mapStagePath(tree: Map<string, GitFileEntry>, stage: MergeStage): string | null {
  const exact = tree.get(stage.path)
  if (exact?.mode === stage.mode && exact.oid === stage.oid) return stage.path
  const matches = [...tree].filter(([, entry]) => entry.mode === stage.mode && entry.oid === stage.oid)
  return matches.length === 1 ? matches[0]![0] : null
}

function isKnownTreeRoot(
  trees: Record<'base' | 'local' | 'remote', Map<string, GitFileEntry>>,
  path: string
): boolean {
  return Object.values(trees).some((tree) => tree.has(path) || [...tree.keys()].some((candidate) => within(path, candidate)))
}

async function filesAreText(rootPath: string, files: ConflictFile[]): Promise<boolean> {
  for (const file of files) {
    if (file.entry.mode === '160000') return false
    const side = await readDiffSide(rootPath, file.entry, file.path)
    if (!side || side.text === null) return false
  }
  return true
}

function mergeOverlapping(groups: Set<string>[]): void {
  for (let left = 0; left < groups.length; left++) {
    for (let right = left + 1; right < groups.length;) {
      if ([...groups[left]!].some((leftPath) =>
        [...groups[right]!].some((rightPath) => pathsOverlap(leftPath, rightPath)))) {
        for (const path of groups[right]!) groups[left]!.add(path)
        groups.splice(right, 1)
        right = left + 1
      } else right++
    }
  }
}

async function resolveTree(
  plan: PreparedPull,
  choices: Record<string, WorkspaceGitMergeChoice>,
  signal: AbortSignal
): Promise<{ files: Map<string, GitFileEntry>; treeOid: string }> {
  const expected = new Set(plan.conflicts.map((conflict) => conflict.path))
  for (const path of Object.keys(choices)) {
    if (!expected.has(path)) throw new Error(`The pull preview has no conflict in ${path}`)
  }
  if (!plan.conflicts.length) {
    return { files: new Map(plan.resultTree), treeOid: plan.resultTreeOid }
  }
  const files = new Map(plan.resultTree)
  for (const conflict of plan.conflicts) {
    for (const path of [...files.keys()]) if (affects(conflict, path)) files.delete(path)
  }
  for (const conflict of plan.conflicts) {
    signal.throwIfAborted()
    if (!Object.prototype.hasOwnProperty.call(choices, conflict.path)) {
      throw new Error(`Resolve the conflict in ${conflict.path}`)
    }
    const choice = choices[conflict.path]
    if (choice === 'local' || choice === 'remote' || choice === 'base') {
      for (const file of conflict[choice]) addResolvedFile(files, file.path, file.entry)
    } else if (choice && typeof choice === 'object' && typeof choice.text === 'string' &&
      conflict.suggestion !== undefined) {
      const bytes = Buffer.from(choice.text)
      if (bytes.length > MAX_MANUAL_MERGE_BYTES) throw new Error('The edited merge result is too large')
      const oid = (await runGit(plan.repoRootPath, ['hash-object', '-w', '--stdin'], bytes, {}, signal))
        .toString('ascii').trim()
      addResolvedFile(files, conflict.path, { oid, mode: manualMode(conflict) })
    } else {
      throw new Error(`Choose a valid resolution for ${conflict.path}`)
    }
  }
  assertTreePaths(files)
  const treeOid = await writeTree(plan, files, signal)
  return { files, treeOid }
}

function addResolvedFile(files: Map<string, GitFileEntry>, path: string, entry: GitFileEntry): void {
  const existing = files.get(path)
  if (existing && (existing.mode !== entry.mode || existing.oid !== entry.oid)) {
    throw new Error(`The selected resolutions produce different files at ${path}`)
  }
  files.set(path, entry)
}

function manualMode(conflict: NativePullConflict): string {
  const base = conflict.base.find((file) => file.path === conflict.path)?.entry.mode
  const local = conflict.local.find((file) => file.path === conflict.path)?.entry.mode
  const remote = conflict.remote.find((file) => file.path === conflict.path)?.entry.mode
  return local === base && remote ? remote : remote === base && local ? local : local ?? remote ?? '100644'
}

async function writeTree(
  plan: PreparedPull,
  files: Map<string, GitFileEntry>,
  signal: AbortSignal
): Promise<string> {
  const directory = dirname(plan.indexPath)
  await mkdir(directory, { recursive: true })
  const temporaryIndex = join(directory, `.tylina-pull-index-${randomUUID()}`)
  try {
    await runGit(plan.repoRootPath, ['read-tree', '--empty'], undefined, { GIT_INDEX_FILE: temporaryIndex }, signal)
    const records = [...files].sort(([left], [right]) => comparePaths(left, right)).map(([path, entry]) => {
      validateGitPath(plan.repoRootPath, path)
      if (!/^(?:100644|100755|120000|160000)$/.test(entry.mode) || !isOid(entry.oid)) {
        throw new Error('Git returned an unsupported tree entry')
      }
      return indexInfoRecord(entry.mode, entry.oid, path)
    })
    await updateIndexInfo(plan.repoRootPath, temporaryIndex, Buffer.concat(records))
    signal.throwIfAborted()
    return (await runGit(plan.repoRootPath, ['write-tree'], undefined, {
      GIT_INDEX_FILE: temporaryIndex
    }, signal)).toString('ascii').trim()
  } finally {
    await unlink(temporaryIndex).catch(() => undefined)
    await unlink(`${temporaryIndex}.lock`).catch(() => undefined)
  }
}

async function assertNoIgnoredObstructions(
  rootPath: string,
  changes: WorkspaceGitPullPreview['changes']
): Promise<void> {
  if (!changes.length) return
  const output = await runGit(rootPath, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard'])
  for (const token of splitNull(output)) {
    if (!token.length) continue
    const ignored = decodeGitPath(token)
    validateGitPath(rootPath, ignored)
    const collision = changes.find((change) => pathsOverlap(change.path, ignored))
    if (collision) {
      throw new Error(`Pull would replace the ignored file ${ignored}. Move it first; nothing was changed.`)
    }
  }
}

function assertNoChangedGitlinks(
  before: Map<string, GitFileEntry>,
  after: Map<string, GitFileEntry>
): void {
  for (const change of diffTrees(before, after)) {
    if (before.get(change.path)?.mode === '160000' || after.get(change.path)?.mode === '160000') {
      throw new Error(`Pulling a changed submodule is not supported yet: ${change.path}`)
    }
  }
}

function assertNoConflictGitlinks(conflicts: NativePullConflict[]): void {
  for (const conflict of conflicts) {
    const gitlink = [...conflict.base, ...conflict.local, ...conflict.remote]
      .find((file) => file.entry.mode === '160000')
    if (gitlink) throw new Error(`Pulling a changed submodule is not supported yet: ${gitlink.path}`)
  }
}

function assertTreePaths(files: Map<string, GitFileEntry>): void {
  const paths = new Set(files.keys())
  for (const path of paths) {
    const segments = path.split('/')
    for (let count = 1; count < segments.length; count++) {
      if (paths.has(segments.slice(0, count).join('/'))) {
        throw new Error('The selected resolutions contain a file/directory conflict')
      }
    }
  }
}

function affects(conflict: NativePullConflict, path: string): boolean {
  return conflict.affectedRoots.some((root) => within(root, path))
}

function pathsOverlap(left: string, right: string): boolean {
  return within(left, right) || within(right, left)
}

function within(parent: string, path: string): boolean {
  return path === parent || path.startsWith(`${parent}/`)
}

function comparePaths(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function splitNull(value: Buffer): Buffer[] {
  const parts: Buffer[] = []
  for (let start = 0; start <= value.length;) {
    const end = value.indexOf(0, start)
    if (end < 0) { parts.push(value.subarray(start)); break }
    parts.push(value.subarray(start, end))
    start = end + 1
    if (start === value.length) { parts.push(Buffer.alloc(0)); break }
  }
  return parts
}

function ascii(value: Buffer | undefined): string {
  return value?.toString('ascii') ?? ''
}

function isOid(value: string): boolean {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)
}

function validateAuthor(author: WorkspaceGitAuthor): void {
  for (const value of [author.name, author.email]) {
    if (typeof value !== 'string' || !value.trim() || /[\r\n\0<>]/.test(value)) {
      throw new Error('Use an author name and email without line breaks or angle brackets')
    }
  }
}
