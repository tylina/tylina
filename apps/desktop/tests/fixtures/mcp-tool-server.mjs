import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

serveStdio(() => {
  const server = new McpServer({
    name: 'Tylina MCP fixture',
    version: '1.0.0'
  })
  server.registerTool('fixture_read', {
    description: 'Read fixture state.',
    inputSchema: z.object({})
  }, async () => ({
    content: [{
      type: 'text',
      text: 'fixture'
    }]
  }))
  return server
})
