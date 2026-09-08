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

/** Validate the same Base64 transport as atob, counting bytes without allocating a decoded buffer. */
export function decodedBase64ByteLength(value: string, limit = 64 * 1024 * 1024): number {
  if (typeof value !== 'string' || value.length > Math.ceil(limit / 3) * 4) throw new Error('The resource exceeds its byte limit')
  let digits = 0, padding = 0
  const invalid = () => { throw new Error('Invalid Base64 resource') }
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code === 9 || code === 10 || code === 12 || code === 13 || code === 32) continue
    if (code === 61) { if (++padding > 2) invalid(); continue }
    if (padding || !((code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) || code === 43 || code === 47)) invalid()
    digits++
  }
  if (digits % 4 === 1 || (padding && ((digits + padding) % 4 !== 0))) invalid()
  const bytes = Math.floor(digits * 3 / 4)
  if (bytes > limit) throw new Error('The resource exceeds its byte limit')
  return bytes
}
