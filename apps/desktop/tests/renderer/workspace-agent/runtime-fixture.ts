import { act } from 'react'
import { vi } from 'vitest'

import {
  TYLINA_WORKSPACE_ENTRY_DRAG_TYPE
} from '../../../../../packages/editor/src/workspace/file-tree-model'
import {
  persistPreferredWorkspaceAgentId,
  readPreferredWorkspaceAgentId
} from '../../../../../packages/editor/src/workspace-agent/preference'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentEvent,
  WorkspaceAgentSessionConfigOption
} from '@tylina/editor-host/workspace-agent'

export function createAgentApiFixture(
  configOptions: WorkspaceAgentSessionConfigOption[] = [],
  { persistDefaultAgent = true }: { persistDefaultAgent?: boolean } = {}
): {
  api: WorkspaceAgentApi
  emit(event: WorkspaceAgentEvent): Promise<void>
} {
  if (persistDefaultAgent && !readPreferredWorkspaceAgentId()) {
    persistPreferredWorkspaceAgentId('bundled-codex')
  }
  let onEvent: ((event: WorkspaceAgentEvent) => void) | null = null
  let nextSessionNumber = 0
  const api: WorkspaceAgentApi = {
    listAgents: vi.fn(async () => ({
      defaultAgentId: 'bundled-codex',
      agents: [{
        id: 'bundled-codex',
        name: 'Codex',
        description: null,
        source: 'bundled' as const,
        launchHint: null
      }]
    })),
    listConfiguredAgents: vi.fn(async () => []),
    saveConfiguredAgent: vi.fn(async (request) => ({
      ...request,
      id: request.id ?? 'configured-agent',
      available: true
    })),
    removeConfiguredAgent: vi.fn(async () => undefined),
    testAgentConnection: vi.fn(async () => ({
      agentName: 'Configured Agent',
      protocolVersion: 1,
      authenticationRequired: false
    })),
    listConfiguredMcpServers: vi.fn(async () => []),
    saveConfiguredMcpServer: vi.fn(async (request) => ({
      ...request,
      id: request.id ?? 'configured-mcp',
      available: true
    })),
    removeConfiguredMcpServer: vi.fn(async () => undefined),
    testMcpServerConnection: vi.fn(async () => ({
      serverName: 'Configured MCP',
      toolCount: 2
    })),
    onMcpControlRequest: vi.fn(() => () => undefined),
    create: vi.fn(async ({ workspaceRootPath, agentId }) => {
      nextSessionNumber += 1
      return {
        id: `agent-${nextSessionNumber}`,
        agentSessionId: `acp-${nextSessionNumber}`,
        agentId: agentId ?? 'bundled-codex',
        title: 'Codex',
        workspaceRootPath,
        cwd: workspaceRootPath,
        agentName: 'Codex',
        protocolVersion: 1,
        status: 'ready' as const,
        disconnected: false,
        reconnectable: false,
        authMethods: [],
        capabilities: {
          listSessions: true,
          loadSession: true,
          resumeSession: true,
          deleteSession: true
        },
        configOptions,
        commands: [],
        usage: null,
        restoration: null
      }
    }),
    listSessions: vi.fn(async () => ({
      sessions: [],
      nextCursor: null,
      canRestore: true,
      restoresHistory: true,
      canDelete: true
    })),
    restoreSession: vi.fn(async () => ({
      status: 'already-open' as const,
      sessionId: 'agent-1'
    })),
    deleteSession: vi.fn(async () => undefined),
    reconnect: vi.fn(async ({ sessionId }) => ({
      id: sessionId,
      agentSessionId: 'acp-1',
      agentId: 'bundled-codex',
      title: 'Codex',
      workspaceRootPath: '/workspace',
      cwd: '/workspace',
      agentName: 'Codex',
      protocolVersion: 1,
      status: 'ready' as const,
      disconnected: false,
      reconnectable: false,
      authMethods: [],
      capabilities: {
        listSessions: true,
        loadSession: true,
        resumeSession: true,
        deleteSession: true
      },
      configOptions,
      commands: [],
      usage: null,
      restoration: null
    })),
    authenticate: vi.fn(async () => undefined),
    prompt: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    setConfigOption: vi.fn(async () => undefined),
    respondPermission: vi.fn(async () => undefined),
    onCatalogChanged: vi.fn(() => () => undefined),
    onMcpServersChanged: vi.fn(() => () => undefined),
    onEvent: vi.fn((handler) => {
      onEvent = handler
      return () => {
        onEvent = null
      }
    }),
    onSetPanelOpen: vi.fn(() => () => undefined),
    onShow: vi.fn(() => () => undefined)
  }
  return {
    api,
    async emit(event) {
      await act(async () => {
        onEvent?.(event)
        if (event.type === 'message-chunk') {
          await new Promise((resolve) => window.setTimeout(resolve, 125))
        }
        await new Promise((resolve) => window.requestAnimationFrame(resolve))
      })
    }
  }
}

export function createDocumentContext({
  documentState = 'content',
  entries
}: {
  documentState?: 'blank' | 'content' | 'unknown'
  entries: Array<{
    path: string
    name: string
    roles: Array<'main' | 'active'>
  }>
}) {
  return {
    workspaceRootPath: '/workspace',
    workspaceName: 'workspace',
    documentState,
    entries: entries.map((entry) => ({
      attachment: {
        kind: 'workspace-entry' as const,
        path: entry.path,
        entryKind: 'file' as const
      },
      name: entry.name,
      roles: entry.roles
    })),
    issues: []
  }
}

export function setTextareaValue(
  textarea: HTMLTextAreaElement,
  value: string
): void {
  const valueSetter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value'
  )?.set
  valueSetter?.call(textarea, value)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

export function openSessionSwitcher(container: HTMLElement): void {
  const trigger = container.querySelector<HTMLButtonElement>(
    '[data-agent-session-switcher] > button'
  )
  act(() => trigger?.click())
}

export async function flushAgentPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

export async function chooseWorkspaceAgent(
  container: HTMLElement,
  agentId = 'bundled-codex'
): Promise<void> {
  const choice = await vi.waitFor(() => {
    const button = container.querySelector<HTMLButtonElement>(
      `[data-agent-id="${agentId}"]`
    )
    if (!button) throw new Error(`Agent choice ${agentId} was not rendered`)
    return button
  })
  await act(async () => {
    choice.click()
    await flushAgentPromises()
  })
}

export function dispatchWorkspaceDrop(
  target: HTMLElement,
  data: string
): void {
  const dataTransfer = {
    types: [TYLINA_WORKSPACE_ENTRY_DRAG_TYPE],
    dropEffect: 'none',
    getData(type: string) {
      return type === TYLINA_WORKSPACE_ENTRY_DRAG_TYPE ? data : ''
    }
  }
  for (const type of ['dragenter', 'dragover', 'drop']) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
    target.dispatchEvent(event)
  }
}
