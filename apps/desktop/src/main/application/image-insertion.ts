import { readFile as readFileFromDisk } from 'node:fs/promises'
import { basename } from 'node:path'

import type {
  InsertImageCommand,
  InsertImageErrorReason
} from '@tylina/editor-host/editor-commands'
import {
  imageMimeTypeForFileName,
  SUPPORTED_IMAGE_MIME_TYPES
} from '@tylina/editor-host/image-types'

const MAX_IMAGE_BYTES = 32 * 1024 * 1024

export function createImageInsertCommandFromBytes({
  contents,
  mimeType,
  suggestedName,
  emptyReason = 'read-failed'
}: {
  contents: Uint8Array
  mimeType: string
  suggestedName?: string
  emptyReason?: InsertImageErrorReason
}): InsertImageCommand {
  if (contents.byteLength === 0) return { kind: 'error', reason: emptyReason }
  if (contents.byteLength > MAX_IMAGE_BYTES) return { kind: 'error', reason: 'too-large' }
  if (!SUPPORTED_IMAGE_MIME_TYPES.has(mimeType.toLowerCase())) {
    return { kind: 'error', reason: 'unsupported-type' }
  }
  return {
    kind: 'insert',
    mimeType: mimeType.toLowerCase(),
    contentsBase64: Buffer.from(contents).toString('base64'),
    ...(suggestedName ? { suggestedName: basename(suggestedName) } : {})
  }
}

export async function readLocalImageInsertCommand({
  path,
  readFile = readFileFromDisk
}: {
  path: string
  readFile?: (path: string) => Promise<Uint8Array>
}): Promise<InsertImageCommand> {
  const mimeType = imageMimeTypeForFileName(path)
  if (!mimeType) return { kind: 'error', reason: 'unsupported-type' }
  try {
    return createImageInsertCommandFromBytes({
      contents: await readFile(path),
      mimeType,
      suggestedName: basename(path)
    })
  } catch {
    return { kind: 'error', reason: 'read-failed' }
  }
}
