export const connection = { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'test-only-key' }
export const chunk = (delta: object, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason }] })
export function stream(values: object[], done = true, fragment = 7) {
  const bytes = new TextEncoder().encode(': keepalive\r\n\r\n' + values.map((value) => `data: ${JSON.stringify(value)}\r\n\r\n`).join('') + (done ? 'data: [DONE]\r\n\r\n' : ''))
  let offset = 0
  return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
    if (offset === bytes.length) { controller.close(); return }
    controller.enqueue(bytes.slice(offset, offset + fragment)); offset = Math.min(bytes.length, offset + fragment)
  } }), { headers: { 'Content-Type': 'text/event-stream' } })
}
