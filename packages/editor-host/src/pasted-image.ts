import { decodeBase64, encodeBase64 } from './base64'
import { createOutputBaseName, createSafeFileStem } from './export-filenames'
import { preferredExtensionForImageMimeType } from './image-types'
import {
  createWorkspacePathBasename,
  createWorkspacePathChild,
  createWorkspacePathExtension,
  createWorkspacePathRelative
} from './workspace-path'
import type {
  WorkspacePastedImagePrepareRequest,
  WorkspacePastedImagePrepareResult,
  WorkspacePreparedResource
} from './workspace-persistence'

export const MAX_PASTED_IMAGE_BYTES = 32 * 1024 * 1024
export const MAX_RICH_PASTE_IMAGES = 32
export const MAX_RICH_PASTE_IMAGE_BYTES = 64 * 1024 * 1024

export interface WorkspaceImportResourcePrepareRequest {
  rootPath: string
  sourceFilePath: string
  kind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
  contentsBase64: string
  suggestedName: string
  mimeType?: string
}

/** Prepare a unique resource in memory. Only the canonical workspace save publishes its bytes. */
export function preparePastedWorkspaceImage(request: WorkspacePastedImagePrepareRequest): WorkspacePastedImagePrepareResult {
  if (!preferredExtensionForImageMimeType(request.mimeType)) {
    throw new Error(`Unsupported clipboard image type: ${request.mimeType}`)
  }
  return prepareWorkspaceImportResource({
    ...request,
    kind: 'image',
    suggestedName: request.suggestedName ?? 'image'
  })
}

/** Allocate a resource path without publishing bytes; source and resource commit together later. */
export function prepareWorkspaceImportResource(
  request: WorkspaceImportResourcePrepareRequest
): WorkspacePreparedResource {
  const imageExtension = request.kind === 'image'
    ? preferredExtensionForImageMimeType(request.mimeType ?? '')
    : null
  if (request.kind === 'image' && !imageExtension) {
    throw new Error(`Unsupported imported image type: ${request.mimeType ?? '(missing)'}`)
  }
  const source = createWorkspacePathRelative({ rootPath: request.rootPath, path: request.sourceFilePath })
  if (!source) throw new Error('Imported resource source file is outside the workspace')
  let bytes: Uint8Array
  try { bytes = decodeBase64(request.contentsBase64, MAX_PASTED_IMAGE_BYTES) }
  catch { throw new Error('Imported resource data is not valid base64 or exceeds 32 MB') }
  if (!bytes.length || encodeBase64(bytes) !== request.contentsBase64) {
    throw new Error('Imported resource data is not valid base64')
  }
  const suggestedBaseName = createWorkspacePathBasename(request.suggestedName)
  const extension = imageExtension ?? boundedResourceExtension(suggestedBaseName)
  const name = createSafeFileStem(createOutputBaseName(suggestedBaseName))
  const file = `${[...(name || 'resource')].slice(0, 40).join('')}-${crypto.randomUUID()}${extension}`
  const path = createWorkspacePathChild({ rootPath: request.rootPath, relativePath: `assets/${file}` })
  const relativePath = [...source.split('/').slice(0, -1).map(() => '..'), 'assets', file].join('/')
  return {
    resource: { path, kind: request.kind, contentsBase64: request.contentsBase64 },
    relativePath
  }
}

function boundedResourceExtension(name: string): string {
  const extension = createWorkspacePathExtension(name).toLowerCase()
  return /^\.[a-z0-9][a-z0-9._-]{0,15}$/u.test(extension) ? extension : '.bin'
}
