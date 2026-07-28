// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  createWorkspaceAgentConversationState
} from '../../../src/renderer/src/workspace-agent/session-state'
import {
  WorkspaceAgentSessionSwitcher
} from '../../../src/renderer/src/workspace-agent/session-switcher'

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
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNewConversation={vi.fn()}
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
      '.workspaceAgentSessionNew'
    ))

    act(() => document.activeElement?.dispatchEvent(new KeyboardEvent(
      'keydown',
      { key: 'Escape', bubbles: true }
    )))
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

function createDescriptor(id: string) {
  return {
    id,
    title: 'Codex',
    workspaceRootPath: '/workspace',
    cwd: '/workspace',
    agentName: 'Codex',
    protocolVersion: 1,
    status: 'ready' as const,
    authMethods: [],
    configOptions: []
  }
}
