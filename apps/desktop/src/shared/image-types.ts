const IMAGE_TYPES = [
  { mimeType: 'image/avif', extensions: ['avif'], preferredExtension: '.avif' },
  { mimeType: 'image/bmp', extensions: ['bmp'], preferredExtension: '.bmp' },
  { mimeType: 'image/gif', extensions: ['gif'], preferredExtension: '.gif' },
  { mimeType: 'image/jpeg', extensions: ['jpg', 'jpeg'], preferredExtension: '.jpg' },
  { mimeType: 'image/png', extensions: ['png'], preferredExtension: '.png' },
  { mimeType: 'image/svg+xml', extensions: ['svg'], preferredExtension: '.svg' },
  { mimeType: 'image/webp', extensions: ['webp'], preferredExtension: '.webp' }
] as const

export const SUPPORTED_IMAGE_MIME_TYPES = new Set<string>(
  IMAGE_TYPES.map(({ mimeType }) => mimeType)
)

export const SUPPORTED_IMAGE_FILE_EXTENSIONS = IMAGE_TYPES.flatMap(
  ({ extensions }) => [...extensions]
)

export function preferredExtensionForImageMimeType(mimeType: string): string | null {
  return IMAGE_TYPES.find((image) => image.mimeType === mimeType.toLowerCase())
    ?.preferredExtension ?? null
}

export function imageMimeTypeForFileName(fileName: string): string | null {
  const extension = fileName.toLowerCase().match(/\.([^.]+)$/u)?.[1]
  if (!extension) return null
  return IMAGE_TYPES.find((image) =>
    (image.extensions as readonly string[]).includes(extension)
  )?.mimeType ?? null
}
