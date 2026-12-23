import { createServer, type ServerResponse } from 'node:http'

/** Actual cross-origin HTTP and SSE; model answers are deterministic test fixtures. */
export async function startAgentApi(script?: (round: number, body: any) => {
  text?: string
  reasoning?: string
  tool?: { name: string; arguments: string }
}) {
  const requests: { mode: string; path: string; headers: Record<string, unknown>; body: any }[] = []
  const rounds = new Map<string, number>()
  let modelEntries: { id: string; supported_parameters?: string[]; reasoning_efforts?: string[]; reasoning?: { supported_efforts: string[] }; architecture?: { input_modalities: string[] } }[] = [{ id: 'fixture-model' }]
  let preflights = 0, cancelled = false, stallNext = false, failNext: number | null = null
  const send = (response: ServerResponse, delta: object, finish: string) => {
    const value = { choices: [{ index: 0, delta, finish_reason: finish }], usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 } }
    response.write(`data: ${JSON.stringify(value)}\r\n\r\n`)
    response.end('data: [DONE]\r\n\r\n')
  }
  const server = createServer(async (request, response) => {
    // This ephemeral fixture serves both local previews and the deployed app under test.
    response.setHeader('Access-Control-Allow-Origin', request.headers.origin ?? 'http://127.0.0.1:4181')
    response.setHeader('Access-Control-Allow-Headers', 'authorization,content-type')
    response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    if (request.method === 'OPTIONS') { preflights++; response.end(); return }
    if (request.url?.endsWith('/models')) { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ data: modelEntries })); return }
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const path = new URL(request.url!, 'http://localhost').pathname
    const mode = path.split('/')[1]
    requests.push({ mode, path, headers: request.headers, body: JSON.parse(Buffer.concat(chunks).toString()) })
    if (failNext !== null) { response.statusCode = failNext; failNext = null; response.end(); return }
    response.setHeader('Content-Type', 'text/event-stream'); response.flushHeaders()
    if (mode === 'stalled' || stallNext) { stallNext = false; response.write(': pending\n\n'); response.on('close', () => { cancelled = true }); return }
    const round = rounds.get(mode) ?? 0; rounds.set(mode, round + 1)
    if (mode === 'responses') {
      if (!path.endsWith('/responses')) {
        response.end(`data: ${JSON.stringify({ type: 'error' })}\r\n\r\n`)
        return
      }
      const output = round === 0 ? [
        { type: 'reasoning', id: 'rs-fixture', summary: [{ type: 'summary_text', text: 'Inspect document.' }], encrypted_content: 'opaque-browser-fixture' },
        { type: 'function_call', id: 'fc-fixture', call_id: 'call-read', name: 'read', arguments: '{"file_path":"main.typ"}', status: 'completed' }
      ] : [{ type: 'message', id: `msg-${round}`, role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: round === 1 ? 'I read the document.' : round === 2 ? 'I continued the conversation.' : 'I continued with the replacement credential.', annotations: [] }] }]
      response.end(`data: ${JSON.stringify({ type: 'response.completed', response: { status: 'completed', output,
        usage: { input_tokens: 20, output_tokens: 8, total_tokens: 28 } } })}\r\n\r\n`)
      return
    }
    if (script) {
      const result = script(round, requests.at(-1)!.body)
      send(response, result.tool ? {
        ...(result.text ? { content: result.text } : {}),
        ...(result.reasoning ? { reasoning_content: result.reasoning } : {}),
        tool_calls: [{ index: 0, id: `call-${round}`, type: 'function', function: result.tool }]
      }
        : { content: result.text ?? 'Completed.' }, result.tool ? 'tool_calls' : 'stop')
      return
    }
    if (mode === 'workspace') {
      const calls = [
        { name: 'read', arguments: '{"file_path":"main.typ"}' },
        { name: 'write', arguments: JSON.stringify({ file_path: 'main.typ', content: '= Browser Agent\n\nEdited through the real workspace. 中文。\n' }) },
        { name: 'tylina', arguments: '{"command":"document.export","args":{"format":"pdf","destination":"exports/Agent.pdf"}}' },
        { name: 'tylina', arguments: '{"command":"document.validate"}' },
        { name: 'tylina', arguments: '{"command":"render.summary"}' },
        { name: 'tylina', arguments: '{"command":"render.page","args":{"page":1,"ppi":72}}' }
      ]
      if (round < calls.length) send(response, { reasoning_content: 'Use the current workspace and real compiler.', tool_calls: [{
        index: 0, id: 'reused-provider-call-id', type: 'function', function: calls[round] }] }, 'tool_calls')
      else send(response, { content: 'The workspace was updated and compiled successfully.' }, 'stop')
      return
    }
    if (round < 2) send(response, { reasoning_content: round === 0 ? '先编译文档。' : '查看真实页面。', tool_calls: [{
      index: 0, id: `call-${round}`, type: 'function', function: round === 0
        ? { name: 'tylina', arguments: '{"command":"document.validate"}' }
        : { name: 'tylina', arguments: '{"command":"render.page","args":{"page":1,"ppi":72}}' }
    }] }, 'tool_calls')
    else send(response, { content: 'The document compiles.' }, 'stop')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The Agent test API did not start')
  return { baseUrl: `http://127.0.0.1:${address.port}/`, requests, preflights: () => preflights, cancelled: () => cancelled,
    setModels(models: (string | typeof modelEntries[number])[]) { modelEntries = models.map((model) => typeof model === 'string' ? { id: model } : model) },
    stallNext() { stallNext = true; cancelled = false },
    failNext(status: number) { failNext = status },
    async close() { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())) } }
}
