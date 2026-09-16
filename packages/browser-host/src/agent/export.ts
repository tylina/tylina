import { sha256 } from '@tylina/agent-tools/crypto'
import type { TylinaMcpToolAppControl } from '@tylina/agent-tools/ports'
import {
  isTylinaMcpSingleFileExportFormat,
  tylinaMcpExportExtension,
  type TylinaMcpRendererRequest,
  type TylinaMcpRendererResult
} from '@tylina/editor-host/tylina-mcp-control'
import { createWorkspacePathChild, createWorkspacePathRelative, createWorkspacePathExtension } from '@tylina/editor-host/workspace-path'
import { createExportDownloads } from '../export'
import { agentWorkspaceFileBytes, type createAgentWorkspace } from './workspace'

export function createAgentExport(workspace: ReturnType<typeof createAgentWorkspace>,
  control: (request: TylinaMcpRendererRequest, signal?: AbortSignal) => Promise<TylinaMcpRendererResult>, signal: AbortSignal): TylinaMcpToolAppControl['exportDocument'] {
  return async ({ mainFile, format, destination, overwrite, ppi }) => {
    const before = workspace.snapshot(), rootPath = before.rootPath
    const target = createWorkspacePathChild({ rootPath, relativePath: destination })
    const singleFile = isTylinaMcpSingleFileExportFormat(format)
    const extension = tylinaMcpExportExtension(format)
    if (singleFile && createWorkspacePathExtension(target).toLowerCase() !== `.${extension}`) {
      throw new Error(`A ${extension.toUpperCase()} export requires a .${extension} destination`)
    }
    const beforeIdentity = workspace.sourceIdentity()
    if (!beforeIdentity || beforeIdentity.rootPath !== rootPath) {
      throw new Error('The Agent workspace is no longer open')
    }
    signal.throwIfAborted()
    const result = await control({ kind: 'export-document', requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath,
      mainFileRelativePath: mainFile, format, destinationPath: target, destinationRelativePath: destination, overwrite, ppi, delivery: 'bytes' }, signal)
    signal.throwIfAborted()
    if (result.kind !== 'export-document' || result.format !== format || result.prepared?.workspaceRootPath !== rootPath ||
      result.prepared.format !== format) throw new Error('The editor did not return the requested export')
    const currentIdentity = workspace.sourceIdentity()
    if (!currentIdentity || currentIdentity.rootPath !== beforeIdentity.rootPath ||
      currentIdentity.sourceRevision !== beforeIdentity.sourceRevision) {
      throw new Error('The workspace changed while export was pending. Export the current document again.')
    }
    const { files } = createExportDownloads(result.prepared)
    if (singleFile && Object.keys(files).length !== 1) {
      throw new Error('A single-file export returned more than one file')
    }
    const changes = await Promise.all(Object.entries(files).map(async ([name, bytes]) => {
      const path = singleFile ? target : createWorkspacePathChild({ rootPath: target, relativePath: name })
      const file = createWorkspacePathRelative({ rootPath, path })!
      const prior = agentWorkspaceFileBytes(before, path)
      if (prior && !overwrite) throw new Error(`The export file already exists: ${file}`)
      return { file, bytes, expectedVersion: prior ? await sha256(prior) : null }
    }))
    await workspace.apply(changes, signal)
    return { kind: 'export-document', format, paths: changes.map((change) => change.file) }
  }
}
