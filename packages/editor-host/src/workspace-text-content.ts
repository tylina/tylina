const binaryExtensions = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.icns',
  '.ttf', '.otf', '.ttc', '.woff', '.woff2', '.zip', '.gz', '.7z', '.tar',
  '.wasm', '.sqlite', '.db', '.mp3', '.mp4', '.mov', '.wav'
])

export function decodeEditableUtf8Text(
  contents: Uint8Array,
  path = ''
): string | null {
  const normalizedPath = path.toLowerCase()
  const extensionStart = normalizedPath.lastIndexOf('.')
  if (
    extensionStart >= 0 &&
    binaryExtensions.has(normalizedPath.slice(extensionStart))
  ) {
    return null
  }
  for (const byte of contents) {
    if (
      byte < 0x20 &&
      byte !== 0x09 &&
      byte !== 0x0a &&
      byte !== 0x0c &&
      byte !== 0x0d
    ) {
      return null
    }
    if (byte === 0x7f) return null
  }

  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(contents)
  } catch {
    return null
  }
}
