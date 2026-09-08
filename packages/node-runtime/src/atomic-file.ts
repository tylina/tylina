import { randomUUID } from 'node:crypto'
import { chmod, link, mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'

const ATOMIC_TEMPORARY_FILE_MARKER = `.tylina-${process.pid}-`

export async function writeAtomicTextFile(path: string, contents: string): Promise<void> {
  await writeAtomicFile(path, contents, 'utf8')
}

export async function writeAtomicBufferFile(
  path: string,
  contents: Uint8Array
): Promise<void> {
  await writeAtomicFile(path, contents)
}

export async function writeNewAtomicTextFile(
  path: string,
  contents: string
): Promise<'written' | 'exists' | 'parent-missing'> {
  return writeNewAtomicBufferFile(path, Buffer.from(contents, 'utf8'))
}

export async function writeNewAtomicBufferFile(
  path: string,
  contents: Uint8Array,
  mode?: number
): Promise<'written' | 'exists' | 'parent-missing'> {
  const parent = await stat(dirname(path)).catch(() => null)
  if (!parent?.isDirectory()) return 'parent-missing'

  const temporaryPath = `${path}${ATOMIC_TEMPORARY_FILE_MARKER}${randomUUID()}.tmp`
  const handle = await open(temporaryPath, 'wx')
  let prepared = false
  try {
    await handle.writeFile(contents)
    if (mode !== undefined) await handle.chmod(mode)
    await handle.sync()
    prepared = true
  } finally {
    await handle.close()
    if (!prepared) {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
    }
  }

  try {
    await link(temporaryPath, path)
    return 'written'
  } catch (error) {
    if (isNodeErrorCode(error, 'EEXIST')) return 'exists'
    if (isNodeErrorCode(error, 'ENOENT')) return 'parent-missing'
    throw error
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
  }
}

async function writeAtomicFile(
  path: string,
  contents: string | Uint8Array,
  encoding?: BufferEncoding
): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const existingMode = await stat(path).then((value) => value.mode).catch(() => undefined)
  const temporaryPath = `${path}${ATOMIC_TEMPORARY_FILE_MARKER}${randomUUID()}.tmp`
  const handle = await open(temporaryPath, 'wx', existingMode)
  let prepared = false

  try {
    await handle.writeFile(contents, encoding ? { encoding } : undefined)
    await handle.sync()
    prepared = true
  } finally {
    await handle.close()
    if (!prepared) {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
    }
  }

  try {
    if (existingMode !== undefined) {
      await chmod(temporaryPath, existingMode)
    }
    await rename(temporaryPath, path)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export function normalizeAtomicFileWatchPath(path: string): string {
  const markerIndex = path.lastIndexOf(ATOMIC_TEMPORARY_FILE_MARKER)
  return markerIndex > 0 && path.endsWith('.tmp')
    ? path.slice(0, markerIndex)
    : path
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  )
}
