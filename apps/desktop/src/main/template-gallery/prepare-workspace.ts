import { lstat, readFile, realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { isPathContained, normalizePortableRelativePath, scanTemplateDirectory } from '@tylina/templates/node/directory-scaffold'
import { createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { ResolvedTemplatePackage } from '@tylina/templates/node/package-scaffold'
import { createWorkspaceResourceKind } from '../workspace-persistence/normalization'

/** Only trusted resolver paths enter this boundary; nothing is written to a user workspace. */
export async function prepareTemplateWorkspace(resolved: ResolvedTemplatePackage): Promise<PersistedWorkspaceRecord> {
  const root = await realpath(resolved.packageRootPath)
  const directory = await realpath(resolved.templateRootPath)
  const metadata = await lstat(resolved.templateRootPath)
  if (!metadata.isDirectory() || metadata.isSymbolicLink() || !isPathContained(root, directory)) {
    throw new Error('Template directory is outside its trusted resource root')
  }
  const entries = await scanTemplateDirectory(directory)
  if (!entries.length || entries.length > 4096) throw new Error('Template exceeds 4096 files')
  const rootPath = createPersistedDraftWorkspaceRootPath(randomUUID())
  const mainFilePath = createWorkspacePathChild({ rootPath,
    relativePath: normalizePortableRelativePath(resolved.entryPath, 'Template entrypoint') })
  const workspace: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', mainFilePath,
    activeSourceFilePath: mainFilePath, files: {}, resources: {} }
  let totalBytes = 0
  for (const entry of entries) {
    const metadata = await lstat(entry.sourcePath)
    if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > 64 * 1024 * 1024) {
      throw new Error('Template contains an unsupported file or exceeds 64 MB per file')
    }
    totalBytes += metadata.size
    if (totalBytes > 128 * 1024 * 1024) throw new Error('Template exceeds 128 MB')
    const path = createWorkspacePathChild({ rootPath, relativePath: entry.relativeSegments.join('/') })
    const bytes = await readFile(entry.sourcePath)
    const contents = decodeEditableUtf8Text(bytes, path)
    if (contents !== null) workspace.files[path] = { path, contents }
    else workspace.resources[path] = { path, kind: createWorkspaceResourceKind(path) ?? 'other', contentsBase64: bytes.toString('base64') }
  }
  if (!workspace.files[mainFilePath]) throw new Error('The template entrypoint is missing or is not UTF-8 text')
  return workspace
}
