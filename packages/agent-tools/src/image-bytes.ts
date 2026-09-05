/** Provider PNG bytes are bounded before allocating the decoded image. */
export function decodeImageBase64(value: string): Uint8Array<ArrayBuffer> {
  if (value.length > Math.ceil(64 * 1024 * 1024 / 3) * 4) throw new Error('The rendered image exceeds 64 MiB')
  const decoded = atob(value), bytes = new Uint8Array(decoded.length)
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index)
  return bytes
}
