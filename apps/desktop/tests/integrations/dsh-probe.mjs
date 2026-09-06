/** Installed only by dsh-bundles.mjs in its isolated, loopback acceptance profile. */
export const inject = ['webServer', 'connection', 'sessionController', 'tools']
export function apply(ctx) {
  let sequence = 0
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/tylina-acceptance', async handler(request, response) {
    const rejection = ctx.connection.requestRejection(request)
    if (rejection !== undefined) { response.writeHead(rejection); response.end(); return }
    try {
      if (request.method !== 'POST' || !request.headers.origin) throw new Error('Browser POST required')
      let raw = ''
      for await (const chunk of request) { raw += chunk; if (raw.length > 1024 * 1024) throw new Error('Request too large') }
      const input = JSON.parse(raw)
      const result = await ctx.sessionController.resolveAgent(input.sessionId)
      if ('error' in result) throw new Error(result.error.message)
      const { agent } = result
      const tylinaContext = (message) => message.source.kind === 'plugin' && message.source.plugin === 'tylina'
      const value = input.action === 'catalog' ? ctx.tools.schemas(agent) : input.action === 'instructions'
        ? { pending: agent.inbox.nextStep.filter(tylinaContext), recorded: agent.session.snapshotEvents()
          .filter((event) => event.type === 'user/message' && tylinaContext(event.data)).map((event) => event.data), status: agent.status }
        : await ctx.tools.execute({ agent, name: input.name, arguments: input.input ?? {}, signal: new AbortController().signal,
          callId: `tylina-acceptance-${++sequence}` })
      response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(value))
    } catch (error) { response.writeHead(400, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ error: error.message })) }
  } }))
}
