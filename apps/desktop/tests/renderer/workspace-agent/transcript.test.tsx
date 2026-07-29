// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AgentTranscriptItem
} from '../../../src/renderer/src/workspace-agent/transcript'
import type {
  WorkspaceAgentTranscriptItem
} from '../../../src/renderer/src/workspace-agent/model'

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('AgentTranscriptItem', () => {
  test('reviews completed mutating tool calls through Workspace History', () => {
    const onShowWorkspaceHistory = vi.fn()
    const container = renderTool({
      status: 'completed',
      kind: 'edit',
      locations: [{ path: '/workspace/main.typ', line: 8 }]
    }, onShowWorkspaceHistory)

    const reviewButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Review changes'
    )
    expect(reviewButton).not.toBeUndefined()

    act(() => reviewButton?.click())
    expect(onShowWorkspaceHistory).toHaveBeenCalledOnce()
  })

  test.each([
    {
      name: 'unfinished edit',
      item: {
        status: 'in_progress' as const,
        kind: 'edit' as const,
        locations: [{ path: '/workspace/main.typ', line: 8 }]
      }
    },
    {
      name: 'completed read',
      item: {
        status: 'completed' as const,
        kind: 'read' as const,
        locations: [{ path: '/workspace/main.typ', line: 8 }]
      }
    },
    {
      name: 'completed edit without a reported location',
      item: {
        status: 'completed' as const,
        kind: 'edit' as const,
        locations: []
      }
    }
  ])('does not offer a misleading review for $name', ({ item }) => {
    const container = renderTool(item, vi.fn())
    expect(container.textContent).not.toContain('Review changes')
  })
})

function renderTool(
  overrides: Partial<Extract<WorkspaceAgentTranscriptItem, { type: 'tool' }>>,
  onShowWorkspaceHistory: () => void
): HTMLDivElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => {
    root.render(
      <AgentTranscriptItem
        item={{
          id: 'tool:1',
          type: 'tool',
          toolCallId: 'tool-1',
          title: 'Edit main.typ',
          kind: 'edit',
          status: 'completed',
          locations: [],
          ...overrides
        }}
        onRespondPermission={vi.fn()}
        onShowWorkspaceHistory={onShowWorkspaceHistory}
      />
    )
  })
  return container
}
