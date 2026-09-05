import { SUPPORTED_CLIPBOARD_IMAGE_MIME_TYPES } from './model'

const MAX_CLIPBOARD_IMAGE_BYTES = 32 * 1024 * 1024

export interface ClipboardImage {
  file: File
  mimeType: string
}

export function extractClipboardImage(clipboardData: DataTransfer): ClipboardImage | null {
  for (const item of Array.from(clipboardData.items)) {
    if (
      item.kind === 'file' &&
      SUPPORTED_CLIPBOARD_IMAGE_MIME_TYPES.has(item.type.toLowerCase())
    ) {
      const file = item.getAsFile()
      if (file) return { file, mimeType: item.type.toLowerCase() }
    }
  }
  const file = Array.from(clipboardData.files).find((file) =>
    SUPPORTED_CLIPBOARD_IMAGE_MIME_TYPES.has(file.type.toLowerCase())
  )
  return file ? { file, mimeType: file.type.toLowerCase() } : null
}

export async function readClipboardImageBase64(file: File): Promise<string> {
  if (file.size <= 0 || file.size > MAX_CLIPBOARD_IMAGE_BYTES) {
    throw new Error('clipboard-image-size')
  }
  const result = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('Could not read clipboard image'))
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Clipboard image reader returned no data'))
    reader.readAsDataURL(file)
  })
  const separator = result.indexOf(',')
  if (separator < 0) throw new Error('Clipboard image reader returned invalid data')
  return result.slice(separator + 1)
}
