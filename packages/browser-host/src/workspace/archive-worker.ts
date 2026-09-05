/// <reference lib="webworker" />
import { zipSync, unzipSync } from 'fflate'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { FILE_SIZE_LIMIT, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT } from './bytes'

const worker = self as unknown as DedicatedWorkerGlobalScope
worker.onmessage = ({ data }: MessageEvent<
  { action: 'pack'; files: Record<string, Uint8Array> } | { action: 'unpack'; bytes: Uint8Array }
>) => {
  try {
    if (data.action === 'pack') {
      const bytes = zipSync(data.files, { level: 6 })
      worker.postMessage({ bytes }, [bytes.buffer])
      return
    }
    if (data.bytes.length > FILE_SIZE_LIMIT) throw new Error('The ZIP exceeds 64 MB')
    let totalSize = 0
    const names = new Set<string>()
    const folders: string[] = []
    const files = unzipSync(data.bytes, { filter(file) {
      const isFolder = file.name.endsWith('/')
      const name = isFolder ? file.name.slice(0, -1) : file.name
      if (!isCanonicalVirtualWorkspaceRelativePath(name) || names.has(name)) {
        throw new Error('The ZIP contains an invalid or duplicate path')
      }
      names.add(name)
      if (names.size > WORKSPACE_FILE_LIMIT) throw new Error('The ZIP exceeds 4096 entries')
      if (!Number.isSafeInteger(file.originalSize) || file.originalSize < 0 || file.originalSize > FILE_SIZE_LIMIT) {
        throw new Error('A ZIP entry exceeds 64 MB')
      }
      totalSize += file.originalSize
      if (totalSize > WORKSPACE_SIZE_LIMIT) throw new Error('The expanded ZIP exceeds 128 MB')
      if (isFolder) folders.push(name)
      return !isFolder
    } })
    if (Object.keys(files).length !== names.size - folders.length) throw new Error('The ZIP reader could not preserve every file')
    worker.postMessage({ files, folders }, Object.values(files).map((bytes) => bytes.buffer))
  } catch (error) {
    worker.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
