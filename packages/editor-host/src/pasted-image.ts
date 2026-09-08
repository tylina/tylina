import { decodeBase64, encodeBase64 } from './base64'
import { createOutputBaseName, createSafeFileStem } from './export-filenames'
import { preferredExtensionForImageMimeType } from './image-types'
import { createWorkspacePathChild, createWorkspacePathRelative } from './workspace-path'
import type { WorkspacePastedImagePrepareRequest, WorkspacePastedImagePrepareResult } from './workspace-persistence'

export const MAX_PASTED_IMAGE_BYTES = 32 * 1024 * 1024
export const MAX_RICH_PASTE_IMAGES = 32
export const MAX_RICH_PASTE_IMAGE_BYTES = 64 * 1024 * 1024

/** Prepare a unique resource in memory. Only the canonical workspace save publishes its bytes. */
export function preparePastedWorkspaceImage(request: WorkspacePastedImagePrepareRequest): WorkspacePastedImagePrepareResult {
  const extension = preferredExtensionForImageMimeType(request.mimeType)
  if (!extension) throw new Error(`Unsupported clipboard image type: ${request.mimeType}`)
  const source = createWorkspacePathRelative({ rootPath: request.rootPath, path: request.sourceFilePath })
  if (!source) throw new Error('Clipboard image source file is outside the workspace')
  let bytes: Uint8Array
  try { bytes = decodeBase64(request.contentsBase64, MAX_PASTED_IMAGE_BYTES) }
  catch { throw new Error('Clipboard image data is not valid base64 or exceeds 32 MB') }
  if (!bytes.length || encodeBase64(bytes) !== request.contentsBase64) throw new Error('Clipboard image data is not valid base64')
  const name = request.suggestedName ? createSafeFileStem(createOutputBaseName(request.suggestedName)) : 'image'
  const file = `${[...(name || 'image')].slice(0, 40).join('')}-${crypto.randomUUID()}${extension}`
  const path = createWorkspacePathChild({ rootPath: request.rootPath, relativePath: `assets/${file}` })
  const relativePath = [...source.split('/').slice(0, -1).map(() => '..'), 'assets', file].join('/')
  return { resource: { path, kind: 'image', contentsBase64: request.contentsBase64 }, relativePath }
}
