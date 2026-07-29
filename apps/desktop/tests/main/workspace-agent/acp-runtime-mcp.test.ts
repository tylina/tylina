import type { McpServer } from '@agentclientprotocol/sdk'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'

import {
  createAcpRuntime
} from '../../../src/main/workspace-agent/acp-runtime'

describe('ACP runtime MCP session setup', () => {
  test('uses the same immutable MCP snapshot for new, load, and resume', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-acp-mcp-'))
    const capturePath = join(rootPath, 'requests.ndjson')
    const mcpServers: McpServer[] = [{
      name: 'Tylina',
      command: process.execPath,
      args: ['/app/tylina-mcp.js'],
      env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }]
    }]
    const runtime = await createAcpRuntime({
      cwd: rootPath,
      callbacks: {
        onUpdate: vi.fn(),
        onUnexpectedExit: vi.fn(),
        requestPermission: vi.fn(async () => ({
          outcome: { outcome: 'cancelled' as const }
        }))
      },
      executablePath: process.execPath,
      args: [fileURLToPath(new URL(
        '../../fixtures/acp-mcp-agent.mjs',
        import.meta.url
      ))],
      fallbackAgentName: 'Fixture',
      env: {
        ...process.env,
        TYLINA_ACP_MCP_CAPTURE_PATH: capturePath
      },
      mcpServers
    })

    try {
      mcpServers[0] = {
        name: 'Mutated',
        command: '/mutated',
        args: [],
        env: []
      }
      const started = await runtime.startSession(rootPath)
      await runtime.restoreSession(started.sessionId, rootPath)
      await runtime.resumeSession(started.sessionId, rootPath)
    } finally {
      await runtime.close()
    }

    const requests = (await readFile(capturePath, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as {
        method: string
        params: { mcpServers: McpServer[] }
      })
    expect(requests.map((request) => request.method)).toEqual([
      'session/new',
      'session/load',
      'session/resume'
    ])
    for (const request of requests) {
      expect(request.params.mcpServers).toEqual([{
        name: 'Tylina',
        command: process.execPath,
        args: ['/app/tylina-mcp.js'],
        env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }]
      }])
    }
  })
})
