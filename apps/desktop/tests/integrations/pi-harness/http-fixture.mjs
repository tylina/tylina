import assert from 'node:assert/strict'

/** Controlled inference only: requests cross real HTTP/SSE; every document tool is real. */
export async function serveModel(request, response, failAfterWrite = false) {
  assert.equal(request.method, 'POST')
  assert.equal(request.headers.authorization, 'Bearer browser-probe-key')
  const parts = []; let bytes = 0
  for await (const part of request) {
    bytes += part.length
    assert.ok(bytes < 8 * 1024 * 1024)
    parts.push(part)
  }
  const body = JSON.parse(Buffer.concat(parts).toString('utf8'))
  assert.equal(body.stream, true)
  assert.equal(body.reasoning_effort, 'max')
  assert.equal(body.tools.length, 6)
  const steps = ['read', 'write', 'tylina', 'tylina']
  const answers = body.messages.filter((message) => message.role === 'tool')
  const index = answers.length, name = steps[index]
  if (failAfterWrite && index === 2) { response.writeHead(503); response.end(); return }
  for (const message of body.messages.filter((message) => message.role === 'assistant' && message.tool_calls)) {
    assert.equal(message.reasoning_content, 'Inspect the current document before editing.')
  }
  let delta = { content: 'Edited, compiled and rendered the document.' }, finish = 'stop'
  if (name) {
    const input = index === 0
      ? { file_path: 'main.typ' }
      : index === 1
        ? {
            file_path: 'main.typ',
            content: '= Pi browser session\n\nEdited through the real Tylina document tool.'
          }
        : index === 2
          ? { command: 'document.validate', args: {} }
          : { command: 'render.page', args: { page: 1, ppi: 48 } }
    delta = { reasoning_content: 'Inspect the current document before editing.',
      tool_calls: [{ index: 0, id: `http-tool-${index}`, type: 'function', function: { name, arguments: JSON.stringify(input) } }] }
    finish = 'tool_calls'
  } else {
    assert.ok(body.messages.some((message) => message.role === 'user' && Array.isArray(message.content) &&
      message.content.some((part) => part.type === 'image_url' && part.image_url.url.startsWith('data:image/png;base64,'))))
  }
  const chunk = { choices: [{ index: 0, delta, finish_reason: finish }],
    usage: { prompt_tokens: 100 + index, completion_tokens: 20, total_tokens: 120 + index } }
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const data = Buffer.from(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`)
  for (let offset = 0; offset < data.length; offset += 17) response.write(data.subarray(offset, offset + 17))
  response.end()
}
