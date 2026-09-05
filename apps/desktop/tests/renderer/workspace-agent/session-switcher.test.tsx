// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  createWorkspaceAgentConversationState
} from '../../../../../packages/editor/src/workspace-agent/session-state'
import {
  WorkspaceAgentSessionSwitcher
} from '../../../../../packages/editor/src/workspace-agent/session-switcher'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace agent session switcher', () => {
  test('opens and traverses conversations from the keyboard', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const first = createWorkspaceAgentConversationState(
      createDescriptor('agent-1'),
      null,
      1
    )
    const second = createWorkspaceAgentConversationState(
      createDescriptor('agent-2'),
      null,
      2
    )

    act(() => root.render(
      <WorkspaceAgentSessionSwitcher
        sessions={[first, second]}
        activeSessionId="agent-1"
        isStarting={false}
        isRestoring={false}
        sessionHistory={{
          sourceSessionId: null,
          status: 'idle',
          sessions: [],
          nextCursor: null,
          canRestore: false,
          restoresHistory: false,
          canDelete: false,
          error: null
        }}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNewConversation={vi.fn()}
        onLoadSessionHistory={vi.fn()}
        onRestoreConversation={vi.fn(async () => true)}
        onDeleteConversation={vi.fn(async () => true)}
      />
    ))
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-agent-session-switcher] > button'
    )
    act(() => trigger?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true
    })))
    await act(async () => {
      await new Promise((resolve) => window.requestAnimationFrame(resolve))
    })

    const sessions = container.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]'
    )
    expect(sessions).toHaveLength(2)
    expect(document.activeElement).toBe(sessions[0])

    act(() => sessions[0]?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      bubbles: true
    })))
    expect(document.activeElement).toBe(container.querySelector(
      '.workspaceAgentSessionHistoryOpenButton'
    ))

    act(() => document.activeElement?.dispatchEvent(new KeyboardEvent(
      'keydown',
      { key: 'Escape', bubbles: true }
    )))
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  test('browses and restores capability-provided previous conversations', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const session = createWorkspaceAgentConversationState(
      createDescriptor('agent-1', 'Kimi Code'),
      null,
      1
    )
    const loadHistory = vi.fn()
    const restoreConversation = vi.fn(async () => true)

    act(() => root.render(
      <WorkspaceAgentSessionSwitcher
        sessions={[session]}
        activeSessionId="agent-1"
        isStarting={false}
        isRestoring={false}
        sessionHistory={{
          sourceSessionId: 'agent-1',
          status: 'ready',
          sessions: [{
            agentSessionId: 'stored-session',
            title: 'Review the introduction',
            updatedAt: '2026-07-29T08:00:00.000Z',
            localSessionId: null
          }],
          nextCursor: null,
          canRestore: true,
          restoresHistory: true,
          canDelete: true,
          error: null
        }}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNewConversation={vi.fn()}
        onLoadSessionHistory={loadHistory}
        onRestoreConversation={restoreConversation}
        onDeleteConversation={vi.fn(async () => true)}
      />
    ))

    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentIdentity'
    )?.click())
    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionHistoryOpenButton'
    )?.click())

    expect(loadHistory).toHaveBeenCalledWith('agent-1')
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    expect(container.textContent).toContain('Previous conversations · Kimi Code')
    expect(container.textContent).toContain('Review the introduction')

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '.workspaceAgentSessionHistoryRow'
      )?.click()
      await Promise.resolve()
    })

    expect(restoreConversation).toHaveBeenCalledWith(
      'agent-1',
      'stored-session'
    )
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  test('confirms before deleting a stored conversation', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const session = createWorkspaceAgentConversationState(
      createDescriptor('agent-1'),
      null,
      1
    )
    const deleteConversation = vi.fn(async () => true)

    act(() => root.render(
      <WorkspaceAgentSessionSwitcher
        sessions={[session]}
        activeSessionId="agent-1"
        isStarting={false}
        isRestoring={false}
        sessionHistory={{
          sourceSessionId: 'agent-1',
          status: 'ready',
          sessions: [{
            agentSessionId: 'stored-session',
            title: 'Old conversation',
            updatedAt: null,
            localSessionId: null
          }],
          nextCursor: null,
          canRestore: true,
          restoresHistory: true,
          canDelete: true,
          error: null
        }}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNewConversation={vi.fn()}
        onLoadSessionHistory={vi.fn()}
        onRestoreConversation={vi.fn(async () => true)}
        onDeleteConversation={deleteConversation}
      />
    ))

    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentIdentity'
    )?.click())
    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionHistoryOpenButton'
    )?.click())
    const deleteButton = container.querySelector<HTMLButtonElement>(
      '[aria-label="Delete conversation: Old conversation"]'
    )
    expect(deleteButton).not.toBeNull()

    act(() => deleteButton?.click())
    expect(deleteConversation).not.toHaveBeenCalled()
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[aria-label="Confirm deletion: Old conversation"]'
      )?.click()
      await Promise.resolve()
    })
    expect(deleteConversation).toHaveBeenCalledWith(
      'agent-1',
      'stored-session'
    )
  })

  test('shows three recent conversations before the full history', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const session = createWorkspaceAgentConversationState(
      createDescriptor('agent-1', 'Kimi Code'),
      null,
      1
    )
    const restoreConversation = vi.fn(async () => true)

    act(() => root.render(
      <WorkspaceAgentSessionSwitcher
        sessions={[session]}
        activeSessionId="agent-1"
        isStarting={false}
        isRestoring={false}
        sessionHistory={{
          sourceSessionId: 'agent-1',
          status: 'ready',
          sessions: Array.from({ length: 4 }, (_value, index) => ({
            agentSessionId: `stored-${index + 1}`,
            title: `Recent ${index + 1}`,
            updatedAt: `2026-07-${29 - index}T08:00:00.000Z`,
            localSessionId: null
          })),
          nextCursor: 'next',
          canRestore: true,
          restoresHistory: true,
          canDelete: true,
          error: null
        }}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNewConversation={vi.fn()}
        onLoadSessionHistory={vi.fn()}
        onRestoreConversation={restoreConversation}
        onDeleteConversation={vi.fn(async () => true)}
      />
    ))

    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentIdentity'
    )?.click())

    expect(container.textContent).toContain('Recent conversations · Kimi Code')
    expect(container.textContent).toContain('Recent 1')
    expect(container.textContent).toContain('Recent 3')
    expect(container.textContent).not.toContain('Recent 4')
    expect(container.textContent).toContain('More conversations')

    await act(async () => {
      const recent = [...container.querySelectorAll<HTMLButtonElement>(
        '.workspaceAgentRecentSessions > button'
      )].find((button) => button.textContent?.includes('Recent 1'))
      recent?.click()
      await Promise.resolve()
    })

    expect(restoreConversation).toHaveBeenCalledWith('agent-1', 'stored-1')
    expect(container.querySelector('[role="menu"]')).toBeNull()
  })
})

function createDescriptor(id: string, agentName = 'Codex') {
  return {
    id,
    agentSessionId: `acp-${id}`,
    agentId: 'bundled-codex',
    title: agentName,
    workspaceRootPath: '/workspace',
    cwd: '/workspace',
    agentName,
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
    configOptions: [],
    commands: [],
    usage: null,
    restoration: null
  }
}
