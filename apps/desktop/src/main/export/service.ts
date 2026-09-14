import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { createOutputBaseName, createPageFileStem, normalizeExportExtension as normalizeExtension } from '@tylina/editor-host/export-filenames'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type { IpcMain } from 'electron'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type {
  ChooseExportDestinationRequest,
  ExportDestination,
  ExportFormatId,
  TinymistExportResponse,
  WriteExportResultRequest,
  WriteExportResultResponse
} from '@tylina/editor-host/export'
import { EXPORT_CHANNELS } from '@tylina/editor-host/export'
import {
  createVirtualWorkspaceRelativePath,
  ephemeralWorkspaceRootPath,
  readPersistedDraftWorkspaceId
} from '@tylina/editor-host/virtual-workspace-path'

export interface ExportFileServiceOptions {
  draftsDirPath: string
  chooseFile?: (options: {
    defaultPath: string
    extension: string
    format: ExportFormatId
  }) => Promise<string | null>
  chooseDirectory?: (options: { defaultPath: string }) => Promise<string | null>
  revealPath?: (path: string) => void | Promise<void>
}

export interface ExportFileService {
  resolveWorkspace(request: { workspace: WorkspaceState }): Promise<WorkspaceState>
  chooseDestination(
    request: ChooseExportDestinationRequest
  ): Promise<ExportDestination | null>
  writeResult(request: WriteExportResultRequest): Promise<WriteExportResultResponse>
}

export function registerExportIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: ExportFileService
): void {
  ipcMain.handle(EXPORT_CHANNELS.resolveWorkspace, (_event, request) =>
    service.resolveWorkspace(request as { workspace: WorkspaceState })
  )
  ipcMain.handle(EXPORT_CHANNELS.chooseDestination, (_event, request) =>
    service.chooseDestination(request as ChooseExportDestinationRequest)
  )
  ipcMain.handle(EXPORT_CHANNELS.writeResult, (_event, request) =>
    service.writeResult(request as WriteExportResultRequest)
  )
}

export function createExportFileService({
  draftsDirPath,
  chooseFile = async () => null,
  chooseDirectory = async () => null,
  revealPath = () => undefined
}: ExportFileServiceOptions): ExportFileService {
  return {
    async resolveWorkspace({ workspace }) {
      const draftId = getDraftId(workspace.rootPath)
      if (!draftId) {
        return workspace
      }

      const storageRootPath = join(draftsDirPath, draftId)
      await mkdir(storageRootPath, { recursive: true })
      return mapWorkspacePaths({
        workspace,
        storageRootPath
      })
    },

    async chooseDestination(request) {
      const outputDirectory = resolveDefaultOutputDirectory({
        workspaceRootPath: request.workspaceRootPath,
        mainFilePath: request.mainFilePath,
        draftsDirPath
      })
      if (request.multiple) {
        const path = await chooseDirectory({ defaultPath: outputDirectory })
        return path ? { kind: 'directory', path } : null
      }

      const defaultPath = join(
        outputDirectory,
        `${createOutputBaseName(request.mainFilePath)}.${normalizeExtension(request.extension)}`
      )
      const path = await chooseFile({
        defaultPath,
        extension: normalizeExtension(request.extension),
        format: request.format
      })
      return path ? { kind: 'file', path } : null
    },

    async writeResult(request) {
      const paths = await writeExportResponse({
        request,
        draftsDirPath
      })
      if (request.reveal && paths[0]) {
        await revealPath(paths[0])
      }
      return { paths }
    }
  }
}

function mapWorkspacePaths({
  workspace,
  storageRootPath
}: {
  workspace: WorkspaceState
  storageRootPath: string
}): WorkspaceState {
  const pathMap = new Map<string, string>()
  const mapPath = (path: string): string => {
    const existing = pathMap.get(path)
    if (existing) {
      return existing
    }
    const relativePath = createDraftRelativePath(workspace.rootPath, path)
    const mapped = relativePath ? join(storageRootPath, ...relativePath.split('/')) : storageRootPath
    pathMap.set(path, mapped)
    return mapped
  }

  return {
    ...workspace,
    rootPath: storageRootPath,
    mainFilePath: mapPath(workspace.mainFilePath),
    files: Object.fromEntries(
      Object.entries(workspace.files).map(([path, file]) => {
        const mappedPath = mapPath(path)
        return [mappedPath, { ...file, path: mappedPath }]
      })
    ),
    resources: Object.fromEntries(
      Object.entries(workspace.resources).map(([path, resource]) => {
        const mappedPath = mapPath(path)
        return [mappedPath, { ...resource, path: mappedPath }]
      })
    )
  }
}

function createDraftRelativePath(rootPath: string, path: string): string {
  const relativePath = createVirtualWorkspaceRelativePath({ rootPath, path })
  if (relativePath === null) {
    throw new Error(`Draft workspace path is outside its root: ${path}`)
  }
  return relativePath
}

async function writeExportResponse({
  request,
  draftsDirPath
}: {
  request: WriteExportResultRequest
  draftsDirPath: string
}): Promise<string[]> {
  const extension = normalizeExtension(request.extension ?? request.format)
  const defaultDirectory = resolveDefaultOutputDirectory({
    workspaceRootPath: request.workspaceRootPath,
    mainFilePath: request.mainFilePath,
    draftsDirPath
  })
  const outputBaseName = createOutputBaseName(request.mainFilePath)

  if (isPagedResponse(request.response)) {
    const { totalPages } = request.response
    const outputDirectory = resolvePagedOutputDirectory(
      request.destination,
      defaultDirectory
    )
    const names = new Set<string>()
    const files = request.response.items.map((item) => {
      const data = decodeExportData(item.data)
      const stem = createPageFileStem({
        template: request.pageNumberTemplate,
        outputBaseName,
        page: item.page + 1,
        totalPages
      })
      const path = join(outputDirectory, `${stem}.${extension}`)
      const key = createWorkspacePathKey(path)
      if (names.has(key)) throw new Error('Page filenames must be unique. Include {p} in the filename template.')
      names.add(key)
      return { path, data }
    })
    await mkdir(outputDirectory, { recursive: true })
    for (const { path, data } of files) await writeFile(path, data)
    return files.map(({ path }) => path)
  }

  const outputPath = resolveSingleOutputPath({
    destination: request.destination,
    defaultDirectory,
    outputBaseName,
    extension
  })
  await mkdir(dirname(outputPath), { recursive: true })
  await writeFile(outputPath, decodeSingleExportData(request))
  return [outputPath]
}

function resolveDefaultOutputDirectory({
  workspaceRootPath,
  mainFilePath,
  draftsDirPath
}: {
  workspaceRootPath: string
  mainFilePath: string
  draftsDirPath: string
}): string {
  const draftId = getDraftId(workspaceRootPath)
  return draftId ? join(draftsDirPath, draftId) : dirname(mainFilePath)
}

function getDraftId(rootPath: string): string | null {
  if (rootPath === ephemeralWorkspaceRootPath) {
    return 'untitled'
  }
  return readPersistedDraftWorkspaceId(rootPath)
}

function resolveSingleOutputPath({
  destination,
  defaultDirectory,
  outputBaseName,
  extension
}: {
  destination: ExportDestination | null
  defaultDirectory: string
  outputBaseName: string
  extension: string
}): string {
  if (!destination) {
    return join(defaultDirectory, `${outputBaseName}.${extension}`)
  }
  if (destination.kind === 'directory') {
    return join(destination.path, `${outputBaseName}.${extension}`)
  }
  return ensureExtension(destination.path, extension)
}

function resolvePagedOutputDirectory(
  destination: ExportDestination | null,
  defaultDirectory: string
): string {
  if (!destination) {
    return defaultDirectory
  }
  return destination.kind === 'directory' ? destination.path : dirname(destination.path)
}

function ensureExtension(path: string, extension: string): string {
  return extname(path).toLowerCase() === `.${extension.toLowerCase()}`
    ? path
    : `${path}.${extension}`
}

function decodeExportData(data: string | null): Buffer {
  if (!data) {
    throw new Error('Tinymist returned no export data')
  }
  return Buffer.from(data, 'base64')
}

function decodeSingleExportData(request: WriteExportResultRequest): Uint8Array {
  if ('items' in request.response) throw new Error('Paged export data requires separate files')
  if (!request.dataBytes) return decodeExportData(request.response.data)
  if (request.response.data !== null) {
    throw new Error('Export data must have one byte representation')
  }
  if (!(request.dataBytes instanceof Uint8Array)) {
    throw new Error('Decoded export data is not a byte array')
  }
  if (request.dataBytes.byteLength > 64 * 1024 * 1024) {
    throw new Error('An exported file exceeds 64 MB')
  }
  return request.dataBytes
}

function isPagedResponse(
  response: TinymistExportResponse
): response is Extract<TinymistExportResponse, { items: unknown }> {
  return 'items' in response
}
