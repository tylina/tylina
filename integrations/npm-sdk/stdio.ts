import { McpServer, fromJsonSchema, type JsonSchemaType } from '@modelcontextprotocol/server'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import type { connectTylinaCommands } from './entries/commands'

/** A transport adapter for one granted editor, never another tool registry or document owner. */
export async function serveTylinaStdio(
  commands: Awaited<ReturnType<typeof connectTylinaCommands>>,
  lifetime: AbortController,
) {
  const { tool, instructions } = await commands.describe()
  lifetime.signal.throwIfAborted()
  const schema = fromJsonSchema<{ command: string; args?: Record<string, unknown> }>(tool.inputSchema as JsonSchemaType)
  const transport = new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 576 * 1024 })
  let active = 0
  let finish!: () => void
  const closed = new Promise<void>((resolve) => { finish = resolve })
  const stop = () => { lifetime.abort(new Error('The MCP connection closed')); finish() }
  const failed = () => {
    process.exitCode = 1
    // Endpoint/protocol errors can reflect credentials. Never echo them to either stream.
    process.stderr.write('Tylina MCP connection failed. Check the editor connection.\n')
    stop()
  }
  process.stdin.once('end', stop)
  process.stdin.once('close', stop)
  lifetime.signal.addEventListener('abort', finish, { once: true })
  const handle = serveStdio(() => {
    const server = new McpServer({ name: 'tylina', version: '1' }, { instructions })
    server.registerTool('tylina', {
      description: tool.description, annotations: tool.annotations, inputSchema: schema,
    }, async (input, context) => {
      const failure = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] })
      if (active >= 16) return failure('Too many pending Tylina commands. Cancel or wait for a current operation.')
      if (Buffer.byteLength(JSON.stringify(input)) > 512 * 1024) return failure('Command input exceeds 512 KiB')
      const signal = AbortSignal.any([lifetime.signal, context.mcpReq.signal])
      active++
      try {
        signal.throwIfAborted()
        const result = await commands.execute(input.command, input.args, { signal })
        return { ...result, structuredContent: result.structuredContent as Record<string, unknown> | undefined }
      } catch {
        return failure(signal.aborted ? 'Tylina command cancelled.'
          : 'Tylina command failed. Check the editor connection; inspect current state before retrying a change.')
      } finally { active-- }
    })
    return server
  }, { transport, maxSubscriptions: 0, onerror: failed })
  try {
    if (process.stdin.readableEnded || process.stdin.destroyed || lifetime.signal.aborted) stop()
    await closed
  } finally {
    lifetime.abort(new Error('The MCP connection closed'))
    process.stdin.off('end', stop); process.stdin.off('close', stop)
    lifetime.signal.removeEventListener('abort', finish)
    await handle.close()
  }
}
