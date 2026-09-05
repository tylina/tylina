import type { TypstSyntaxMode } from '../source-editor/language-service/code-context'
import { SUPPORTED_IMAGE_MIME_TYPES } from '@tylina/editor-host/image-types'

export const SUPPORTED_CLIPBOARD_IMAGE_MIME_TYPES = SUPPORTED_IMAGE_MIME_TYPES

export function createTypstImageInsertion({
  mode,
  relativePath
}: {
  mode: TypstSyntaxMode
  relativePath: string
}): string | null {
  if (relativePath.includes('\\')) {
    throw new Error('Image insertion path must use the portable workspace path protocol')
  }
  const escapedPath = escapeTypstStringContents(relativePath)
  if (mode === 'markup' || mode === 'math') return `#image("${escapedPath}")`
  if (mode === 'code') return `image("${escapedPath}")`
  if (mode === 'string') return escapedPath
  return null
}

function escapeTypstStringContents(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
}
