import { resolve } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

import { findRepoRootPath } from '../../../../../tests/repo-root'
import {
  createAcpRuntime
} from '../../../src/main/workspace-agent/acp-runtime'

describe('ACP runtime session resume', () => {
  test('uses the stable session/resume method without history replay', async () => {
    const runtime = await createAcpRuntime({
      cwd: process.cwd(),
      callbacks: {
        onUpdate: vi.fn(),
        onUnexpectedExit: vi.fn(),
        requestPermission: vi.fn(async () => ({
          outcome: { outcome: 'cancelled' as const }
        }))
      },
      executablePath: process.execPath,
      args: [resolve(findRepoRootPath(), 'tests/fixtures/acp-resume-agent.mjs')],
      fallbackAgentName: 'Fixture'
    })

    try {
      expect(runtime.sessionCapabilities.resumeSession).toBe(true)
      expect(runtime.sessionCapabilities.deleteSession).toBe(true)
      const started = await runtime.startSession(process.cwd())
      await expect(
        runtime.resumeSession(started.sessionId, process.cwd())
      ).resolves.toEqual({
        sessionId: started.sessionId,
        restoration: 'resumed',
        configOptions: [],
        source: 'none'
      })
      await expect(runtime.deleteSession(started.sessionId)).resolves.toBeUndefined()
      await expect(
        runtime.resumeSession(started.sessionId, process.cwd())
      ).rejects.toThrow()
    } finally {
      await runtime.close()
    }
  })
})
