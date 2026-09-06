/** Portable JSON transport; byte budgets are checked before allocating decoded resources. */
export function encodeBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 0x8000) chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)))
  return btoa(chunks.join(''))
}

export function decodeBase64(value: string, limit = 64 * 1024 * 1024): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length > Math.ceil(limit / 3) * 4) throw new Error('The resource exceeds its byte limit')
  const decoded = atob(value)
  if (decoded.length > limit) throw new Error('The resource exceeds its byte limit')
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0))
}
