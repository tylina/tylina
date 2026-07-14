import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, posix, relative, resolve } from 'node:path'

import type {
  WorkspacePastedImageDiscardRequest,
  WorkspacePastedImageWriteRequest,
  WorkspacePastedImageWriteResult
} from '../../shared/workspace-persistence'
import { createDraftDirectoryPath, createDraftIdFromRootPath, createDraftStoragePath, isUntitledDraftRootPath } from './drafts'
import { isNodeErrorCode } from './normalization'
import { isPathInsideWorkspace, isSafeWorkspaceEntryName } from './path-boundary'
import { preferredExtensionForImageMimeType } from '../../shared/image-types'

const MAX_PASTED_IMAGE_BYTES = 32 * 1024 * 1024
export async function writePastedWorkspaceImage({
  request,
  draftsDirPath
}: {
  request: WorkspacePastedImageWriteRequest
  draftsDirPath: string
}): Promise<WorkspacePastedImageWriteResult> {
  const extension = preferredExtensionForImageMimeType(request.mimeType)
  if (!extension) {
    throw new Error(`Unsupported clipboard image type: ${request.mimeType}`)
  }
  const contents = decodeImageBase64(request.contentsBase64)
  const initialName = createInitialImageName(request.suggestedName, extension)
  const location = createPastedImageLocation({
    rootPath: request.rootPath,
    sourceFilePath: request.sourceFilePath,
    draftsDirPath
  })
  await mkdir(location.assetsStoragePath, { recursive: true })

  for (let index = 0; index < 10_000; index += 1) {
    const fileName = createCollisionName(initialName, index)
    const storagePath = join(location.assetsStoragePath, fileName)
    try {
      await writeFile(storagePath, contents, { flag: 'wx' })
      const resourcePath = location.createResourcePath(fileName)
      return {
        resource: {
          path: resourcePath,
          kind: 'image',
          contentsBase64: contents.toString('base64')
        },
        relativePath: location.createRelativePath(resourcePath)
      }
    } catch (error) {
      if (isNodeErrorCode(error, 'EEXIST')) continue
      throw error
    }
  }

  throw new Error('Could not allocate a unique image name in assets')
}

export async function discardPastedWorkspaceImage({
  request,
  draftsDirPath
}: {
  request: WorkspacePastedImageDiscardRequest
  draftsDirPath: string
}): Promise<void> {
  const expectedContents = decodeImageBase64(request.contentsBase64)
  const storagePath = createPastedImageStoragePath({
    rootPath: request.rootPath,
    resourcePath: request.resourcePath,
    draftsDirPath
  })
  if (!storagePath) return

  const currentContents = await readFile(storagePath).catch(() => null)
  if (!currentContents || !currentContents.equals(expectedContents)) return
  await rm(storagePath, { force: true })
}

interface PastedImageLocation {
  assetsStoragePath: string
  createResourcePath(fileName: string): string
  createRelativePath(resourcePath: string): string
}

function createPastedImageLocation({
  rootPath,
  sourceFilePath,
  draftsDirPath
}: {
  rootPath: string
  sourceFilePath: string
  draftsDirPath: string
}): PastedImageLocation {
  if (isUntitledDraftRootPath(rootPath)) {
    const normalizedRootPath = normalizeVirtualPath(rootPath)
    const normalizedSourceFilePath = normalizeVirtualPath(sourceFilePath)
    if (!isVirtualPathInside(normalizedRootPath, normalizedSourceFilePath)) {
      throw new Error('Clipboard image source file is outside the draft workspace')
    }
    const dirPath = createDraftDirectoryPath(
      draftsDirPath,
      createDraftIdFromRootPath(normalizedRootPath)
    )
    const assetsVirtualPath = `${normalizedRootPath}/assets`
    const assetsStoragePath = createDraftStoragePath({
      dirPath,
      rootPath: normalizedRootPath,
      virtualPath: assetsVirtualPath
    })
    if (!assetsStoragePath) throw new Error('Could not resolve the draft assets directory')
    return {
      assetsStoragePath,
      createResourcePath: (fileName) => `${assetsVirtualPath}/${fileName}`,
      createRelativePath: (resourcePath) =>
        posix.relative(posix.dirname(normalizedSourceFilePath), resourcePath)
    }
  }

  const normalizedRootPath = resolve(rootPath)
  const normalizedSourceFilePath = resolve(sourceFilePath)
  if (!isPathInsideWorkspace({
    rootPath: normalizedRootPath,
    path: normalizedSourceFilePath,
    allowRoot: false
  })) {
    throw new Error('Clipboard image source file is outside the workspace')
  }
  const assetsStoragePath = join(normalizedRootPath, 'assets')
  return {
    assetsStoragePath,
    createResourcePath: (fileName) => join(assetsStoragePath, fileName),
    createRelativePath: (resourcePath) =>
      relative(dirname(normalizedSourceFilePath), resourcePath).replaceAll('\\', '/')
  }
}

function createPastedImageStoragePath({
  rootPath,
  resourcePath,
  draftsDirPath
}: {
  rootPath: string
  resourcePath: string
  draftsDirPath: string
}): string | null {
  if (isUntitledDraftRootPath(rootPath)) {
    const normalizedRootPath = normalizeVirtualPath(rootPath)
    const normalizedResourcePath = normalizeVirtualPath(resourcePath)
    const assetsVirtualPath = `${normalizedRootPath}/assets`
    if (!isVirtualPathInside(assetsVirtualPath, normalizedResourcePath)) return null
    return createDraftStoragePath({
      dirPath: createDraftDirectoryPath(
        draftsDirPath,
        createDraftIdFromRootPath(normalizedRootPath)
      ),
      rootPath: normalizedRootPath,
      virtualPath: normalizedResourcePath
    })
  }

  const assetsPath = join(resolve(rootPath), 'assets')
  const normalizedResourcePath = resolve(resourcePath)
  return isPathInsideWorkspace({
    rootPath: assetsPath,
    path: normalizedResourcePath,
    allowRoot: false
  }) &&
    normalizedResourcePath !== assetsPath
    ? normalizedResourcePath
    : null
}

function createInitialImageName(suggestedName: string | undefined, extension: string): string {
  const candidate = suggestedName ? basename(suggestedName) : ''
  const candidateBase = candidate ? basename(candidate, extname(candidate)) : ''
  const fileName = candidateBase ? `${candidateBase}${extension}` : `image${extension}`
  return isSafeWorkspaceEntryName(fileName) ? fileName : `image${extension}`
}

function createCollisionName(initialName: string, index: number): string {
  if (index === 0) return initialName
  const extension = extname(initialName)
  return `${basename(initialName, extension)}-${index}${extension}`
}

function decodeImageBase64(value: string): Buffer {
  if (!value || value.length > Math.ceil(MAX_PASTED_IMAGE_BYTES / 3) * 4 + 4) {
    throw new Error('Clipboard image is empty or too large')
  }
  const contents = Buffer.from(value, 'base64')
  if (
    contents.length === 0 ||
    contents.length > MAX_PASTED_IMAGE_BYTES ||
    contents.toString('base64') !== value
  ) {
    throw new Error('Clipboard image data is not valid base64')
  }
  return contents
}

function normalizeVirtualPath(path: string): string {
  return path.replaceAll('\\', '/').replace(/\/+$/u, '') || '/'
}

function isVirtualPathInside(rootPath: string, path: string): boolean {
  return path === rootPath || path.startsWith(`${rootPath}/`)
}
