import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { decodeBase64, type ImportedFile } from './bytes'
import { requireWorkspacePath } from './model'

function archiveRequest<T>(data: unknown, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const worker = new Worker(new URL('./archive-worker.ts', import.meta.url), { type: 'module', name: 'Tylina archive' })
    const finish = () => { clearTimeout(timeout); signal?.removeEventListener('abort', abort); worker.terminate() }
    const abort = () => { finish(); reject(signal?.reason) }
    const timeout = setTimeout(() => { finish(); reject(new Error('The archive operation timed out')) }, 60_000)
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => { finish(); reject(new Error(event.message || 'The archive worker failed')) }
    worker.onmessageerror = () => { finish(); reject(new Error('Could not read the archive worker response')) }
    worker.onmessage = ({ data }) => {
      finish()
      if (data.error) reject(new Error(data.error))
      else resolve(data)
    }
    try { worker.postMessage(data) }
    catch (error) { finish(); reject(error) }
  })
}

export async function unpackWorkspace(bytes: Uint8Array, signal?: AbortSignal): Promise<{ files: ImportedFile[]; folders: string[] }> {
  const result = await archiveRequest<{ files: Record<string, Uint8Array>; folders: string[] }>({ action: 'unpack', bytes }, signal)
  return { files: Object.entries(result.files).map(([path, bytes]) => ({ path, bytes })), folders: result.folders }
}

export async function packWorkspace(workspace: PersistedWorkspaceRecord, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  for (const path of workspace.filePaths ?? []) if (!workspace.files[path] && !workspace.resources[path]) {
    throw new Error(`Read the file contents before exporting the workspace: ${requireWorkspacePath(workspace, path)}`)
  }
  const files: Record<string, Uint8Array> = Object.create(null)
  for (const [path, file] of Object.entries(workspace.files)) files[requireWorkspacePath(workspace, path)] = new TextEncoder().encode(file.contents)
  for (const [path, resource] of Object.entries(workspace.resources)) {
    if (resource.contentsBase64 === undefined) throw new Error(`Resource bytes are unavailable: ${path}`)
    files[requireWorkspacePath(workspace, path)] = decodeBase64(resource.contentsBase64)
  }
  for (const path of workspace.folders ?? []) files[`${requireWorkspacePath(workspace, path)}/`] = new Uint8Array()
  return packFiles(files, signal)
}

/** Compression stays in an owning Worker for both workspace and export archives. */
export async function packFiles(files: Record<string, Uint8Array>, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  return (await archiveRequest<{ bytes: Uint8Array<ArrayBuffer> }>({ action: 'pack', files }, signal)).bytes
}
