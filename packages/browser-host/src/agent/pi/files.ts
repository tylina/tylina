import { FileError, type Context, type FileSystem, type Result } from '@earendil-works/pi-agent-core'
import { join } from 'pathe'
import { createPiFileDatabase } from './file-database'

/** A session-private byte namespace, separate from canonical document files and exported ZIPs. */
export function createPiFileSystem(name: string, scope: string, maxBytes?: number): FileSystem {
  const database = createPiFileDatabase(name, scope, maxBytes)
  const guard = async <T>(path: string, context: Context, operation: (path: string) => T | Promise<T>): Promise<Result<T, FileError>> => {
    try { context.abortSignal?.throwIfAborted(); return { ok: true, value: await operation(database.absolute(path)) } }
    catch (error) {
      const code = context.abortSignal?.aborted ? 'aborted' :
        error instanceof DOMException && ['SecurityError', 'QuotaExceededError'].includes(error.name) ? 'permission_denied' : 'unknown'
      return { ok: false, error: error instanceof FileError ? error :
        new FileError(code, error instanceof Error ? error.message : 'Pi conversation storage failed', path) }
    }
  }
  const encode = (content: string | Uint8Array) => typeof content === 'string' ? new TextEncoder().encode(content) : content.slice()
  const fs: FileSystem = {
    cwd: '/',
    absolutePath: (path, context) => guard(path, context, (path) => path),
    joinPath: (parts, context) => guard('/', context, () => join(...parts)),
    readTextFile: (path, context) => guard(path, context, async (path) => new TextDecoder().decode(await database.bytes(path, context))),
    readBinaryFile: (path, context) => guard(path, context, (path) => database.bytes(path, context)),
    readTextLines: (path, options, context) => guard(path, context, (path) => database.lines(path, options?.maxLines ?? Infinity, context)),
    writeFile: (path, content, context) => guard(path, context, (path) => database.write(path, encode(content), false, context)),
    appendFile: (path, content, context) => guard(path, context, (path) => database.write(path, encode(content), true, context)),
    renameFile: (source, destination, context) => guard(source, context, (source) => database.rename(source, database.absolute(destination), context)),
    fileInfo: (path, context) => guard(path, context, (path) => database.info(path, context)),
    listDir: (path, context) => guard(path, context, (path) => database.list(path, context)),
    canonicalPath: (path, context) => guard(path, context, async (path) => (await database.info(path, context)).path),
    exists: (path, context) => guard(path, context, async (path) => {
      try { await database.info(path, context); return true }
      catch (error) { if (error instanceof FileError && error.code === 'not_found') return false; throw error }
    }),
    createDir: (path, options, context) => guard(path, context, (path) => database.mkdir(path, options?.recursive ?? true, context)),
    remove: (path, options, context) => guard(path, context, (path) => database.remove(path, options?.recursive ?? false, options?.force ?? false, context)),
    createTempDir: (prefix, context) => guard('/', context, async () => {
      const path = join('/tmp', `${prefix ?? 'tmp-'}${crypto.randomUUID()}`)
      await database.mkdir(path, true, context); return path
    }),
    createTempFile: (options, context) => guard('/', context, async () => {
      const path = join('/tmp', `${options?.prefix ?? ''}${crypto.randomUUID()}${options?.suffix ?? ''}`)
      await database.write(path, new Uint8Array(), false, context); return path
    }),
    async cleanup() { database.close() }
  }
  return fs
}
