/** Bound network buffers before JSON parsing or image decoding. Oversized streams are cancelled. */
export async function readTemplateResponse(response: Response, maximumBytes: number): Promise<Buffer> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    await response.body?.cancel()
    throw new Error('Template response exceeds its byte budget')
  }
  if (!response.body) throw new Error('Template response has no body')
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    length += chunk.byteLength
    if (length > maximumBytes) throw new Error('Template response exceeds its byte budget')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}
