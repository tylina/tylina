import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { IpcMain } from 'electron'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type {
  ChooseExportDestinationRequest,
  ExportDestination,
  ExportFormatId,
  TinymistExportResponse,
  WriteExportResultRequest,
  WriteExportResultResponse
} from '../../shared/export'
import { EXPORT_CHANNELS } from '../../shared/export'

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
  const normalizedRoot = normalizeVirtualPath(rootPath)
  const normalizedPath = normalizeVirtualPath(path)
  if (normalizedPath === normalizedRoot) {
    return ''
  }
  const prefix = `${normalizedRoot}/`
  if (!normalizedPath.startsWith(prefix)) {
    throw new Error(`Draft workspace path is outside its root: ${path}`)
  }
  return normalizedPath.slice(prefix.length)
}

function normalizeVirtualPath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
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
    const outputDirectory = resolvePagedOutputDirectory(
      request.destination,
      defaultDirectory
    )
    await mkdir(outputDirectory, { recursive: true })
    const paths: string[] = []
    for (const item of request.response.items) {
      const data = decodeExportData(item.data)
      const stem = createPageFileStem({
        template: request.pageNumberTemplate,
        outputBaseName,
        page: item.page + 1,
        totalPages: request.response.totalPages
      })
      const path = join(outputDirectory, `${stem}.${extension}`)
      await writeFile(path, data)
      paths.push(path)
    }
    return paths
  }

  const outputPath = resolveSingleOutputPath({
    destination: request.destination,
    defaultDirectory,
    outputBaseName,
    extension
  })
  await mkdir(dirname(outputPath), { recursive: true })
  await writeFile(outputPath, decodeExportData(request.response.data))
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
  const normalized = rootPath.replace(/\\/gu, '/').replace(/\/+$/u, '')
  if (normalized === '/untitled') {
    return 'untitled'
  }
  if (!normalized.startsWith('/drafts/')) {
    return null
  }
  return normalized.slice('/drafts/'.length).split('/').filter(Boolean)[0] ?? null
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

function createPageFileStem({
  template,
  outputBaseName,
  page,
  totalPages
}: {
  template: string | undefined
  outputBaseName: string
  page: number
  totalPages: number
}): string {
  const width = Math.max(1, String(Math.max(1, totalPages)).length)
  const source = template?.trim() || `${outputBaseName}-{0p}`
  const formatted = source
    .replaceAll('{0p}', String(page).padStart(width, '0'))
    .replaceAll('{p}', String(page))
    .replaceAll('{n}', String(page).padStart(width, '0'))
    .replaceAll('{t}', String(totalPages))
  const safeName = basename(formatted, extname(formatted))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '-')
    .trim()
  return safeName || `${outputBaseName}-${String(page).padStart(width, '0')}`
}

function createOutputBaseName(mainFilePath: string): string {
  return basename(mainFilePath, extname(mainFilePath)) || 'document'
}

function ensureExtension(path: string, extension: string): string {
  return extname(path).toLowerCase() === `.${extension.toLowerCase()}`
    ? path
    : `${path}.${extension}`
}

function normalizeExtension(extension: string): string {
  const normalized = extension.trim().replace(/^\.+/u, '').replace(/[^a-zA-Z0-9]+/gu, '')
  if (!normalized) {
    throw new Error('Export file extension is missing')
  }
  return normalized
}

function decodeExportData(data: string | null): Buffer {
  if (!data) {
    throw new Error('Tinymist returned no export data')
  }
  return Buffer.from(data, 'base64')
}

function isPagedResponse(
  response: TinymistExportResponse
): response is Extract<TinymistExportResponse, { items: unknown }> {
  return 'items' in response
}
