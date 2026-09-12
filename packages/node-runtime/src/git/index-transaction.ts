import { randomUUID } from 'node:crypto'
import { open, lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { readOptionalFile, type GitStatusSnapshot } from './status'
import { runGit } from './process'

export async function updateIndexAtomically<T>(
  snapshot: GitStatusSnapshot,
  update: (temporaryIndex: string) => Promise<T>,
  validate?: () => Promise<void>
): Promise<T> {
  const { indexPath, indexBytes, head } = snapshot
  const rootPath = snapshot.location.rootPath
  const directory = dirname(indexPath)
  await mkdir(directory, { recursive: true })
  const temporaryIndex = join(directory, `.tylina-index-${randomUUID()}`)
  const lockPath = `${indexPath}.lock`
  let lockHandle: Awaited<ReturnType<typeof open>> | null = null
  let ownsLock = false

  try {
    if (indexBytes) await writeFile(temporaryIndex, indexBytes, { flag: 'wx', mode: 0o600 })
    else {
      await runGit(rootPath, ['read-tree', ...(head ? [head] : ['--empty'])], undefined, { GIT_INDEX_FILE: temporaryIndex })
    }
    const result = await update(temporaryIndex)
    const nextIndex = await readFile(temporaryIndex)
    try {
      if ((await lstat(indexPath)).isSymbolicLink()) throw new Error('The Git index is a symbolic link and cannot be updated safely')
    } catch (error) {
      if (!isMissing(error)) throw error
    }

    lockHandle = await open(lockPath, 'wx', 0o600)
    ownsLock = true
    const currentIndex = await readOptionalFile(indexPath)
    if (!sameBytes(indexBytes, currentIndex)) {
      throw new Error('Git index changed while you were reviewing it. Refresh the changes and try again.')
    }
    await assertHeadSnapshot(snapshot)
    await validate?.()
    await lockHandle.writeFile(nextIndex)
    await lockHandle.sync()
    await lockHandle.close()
    lockHandle = null
    await rename(lockPath, indexPath)
    ownsLock = false
    return result
  } catch (error) {
    if (lockHandle) await lockHandle.close().catch(() => {})
    if (ownsLock) await unlink(lockPath).catch(() => {})
    throw error
  } finally {
    await unlink(temporaryIndex).catch(() => {})
    await unlink(`${temporaryIndex}.lock`).catch(() => {})
  }
}

export async function updateIndexInfo(rootPath: string, temporaryIndex: string, records: Buffer): Promise<void> {
  if (records.length) await runGit(rootPath, ['update-index', '-z', '--index-info'], records, { GIT_INDEX_FILE: temporaryIndex })
}

export function indexInfoRecord(mode: string | '0', oid: string, path: string): Buffer {
  if (path.includes('\0') || path.includes('\n')) {
    // -z handles line breaks; NUL is not a valid filesystem path.
    if (path.includes('\0')) throw new Error('Invalid path in Git index update')
  }
  return Buffer.from(`${mode} ${oid}\t${path}\0`)
}

export function zeroOid(objectFormat: 'sha1' | 'sha256'): string {
  return '0'.repeat(objectFormat === 'sha1' ? 40 : 64)
}

function sameBytes(left: Buffer | null, right: Buffer | null): boolean {
  return left === null || right === null ? left === right : left.equals(right)
}

function isMissing(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
}

async function assertHeadSnapshot(snapshot: GitStatusSnapshot): Promise<void> {
  const rootPath = snapshot.location.rootPath
  const [head, headRef] = await Promise.all([
    optionalGit(rootPath, ['rev-parse', '--verify', 'HEAD']),
    optionalGit(rootPath, ['symbolic-ref', '--quiet', 'HEAD'])
  ])
  if ((head?.toString('ascii').trim() || null) !== snapshot.head
    || (headRef?.toString('utf8').trim() || null) !== snapshot.headRef) {
    throw new Error('Git branch or HEAD changed while you were reviewing it. Refresh and try again.')
  }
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
