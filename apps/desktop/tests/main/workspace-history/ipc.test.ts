import { describe, expect, test, vi } from 'vitest'

import { registerWorkspaceHistoryIpc } from '../../../src/main/workspace-history/ipc'
import type { WorkspaceHistoryService } from '../../../src/main/workspace-history/service'
import { WORKSPACE_HISTORY_CHANNELS } from '../../../src/shared/workspace-history'

describe('workspace history IPC', () => {
  test('routes record, list, and read through the validated service boundary', async () => {
    const handlers = new Map<string, (_event: unknown, value: unknown) => unknown>()
    const service: WorkspaceHistoryService = {
      record: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockResolvedValue([]),
      read: vi.fn().mockResolvedValue(null),
      deleteWorkspace: vi.fn().mockResolvedValue(undefined),
      moveWorkspace: vi.fn().mockResolvedValue(undefined)
    }
    registerWorkspaceHistoryIpc({
      handle(channel, handler) {
        handlers.set(channel, handler as (_event: unknown, value: unknown) => unknown)
        return this as never
      }
    }, service)
    const request = {
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      sourceRevision: 0,
      files: { '/workspace/main.typ': '= Main\n' },
      mode: 'checkpoint',
      agentEdit: {
        agentId: 'configured-kimi',
        agentSessionId: 'session-1',
        toolCallId: 'tool-1',
        filePath: '/workspace/main.typ'
      }
    }

    await handlers.get(WORKSPACE_HISTORY_CHANNELS.record)?.(null, request)
    await handlers.get(WORKSPACE_HISTORY_CHANNELS.list)?.(null, '/workspace')
    await handlers.get(WORKSPACE_HISTORY_CHANNELS.read)?.(null, {
      rootPath: '/workspace',
      id: '1000-aaaaaaaaaaaa'
    })

    expect(service.record).toHaveBeenCalledWith(request)
    expect(service.list).toHaveBeenCalledWith('/workspace')
    expect(service.read).toHaveBeenCalledWith('/workspace', '1000-aaaaaaaaaaaa')
  })

  test('normalizes malformed list and read arguments before they reach storage', async () => {
    const handlers = new Map<string, (_event: unknown, value: unknown) => unknown>()
    const service: WorkspaceHistoryService = {
      record: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockResolvedValue([]),
      read: vi.fn().mockResolvedValue(null),
      deleteWorkspace: vi.fn().mockResolvedValue(undefined),
      moveWorkspace: vi.fn().mockResolvedValue(undefined)
    }
    registerWorkspaceHistoryIpc({
      handle(channel, handler) {
        handlers.set(channel, handler as (_event: unknown, value: unknown) => unknown)
        return this as never
      }
    }, service)

    await handlers.get(WORKSPACE_HISTORY_CHANNELS.record)?.(null, null)
    await handlers.get(WORKSPACE_HISTORY_CHANNELS.list)?.(null, 42)
    await handlers.get(WORKSPACE_HISTORY_CHANNELS.read)?.(null, null)

    expect(service.record).toHaveBeenCalledWith({
      rootPath: '', mainFilePath: '', sourceRevision: -1, files: {}
    })
    expect(service.list).toHaveBeenCalledWith('')
    expect(service.read).toHaveBeenCalledWith('', '')
  })
})
