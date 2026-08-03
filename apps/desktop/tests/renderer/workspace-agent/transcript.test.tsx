// @vitest-environment happy-dom

import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AgentTranscript,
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
  test('expands one tool call to reveal its bounded protocol details', () => {
    const container = renderTool({
      title: 'mcp.Tylina.tylina_render_page',
      details: {
        input: '{\n  "page": 2\n}',
        output: '{\n  "status": "ok"\n}'
      }
    }, vi.fn())
    const disclosure = container.querySelector<HTMLDetailsElement>(
      '[data-agent-tool-details]'
    )

    expect(disclosure).not.toBeNull()
    expect(disclosure?.open).toBe(false)
    expect(disclosure?.textContent).toContain('Input')
    expect(disclosure?.textContent).toContain('"page": 2')

    act(() => disclosure?.querySelector('summary')?.click())
    expect(disclosure?.open).toBe(true)
  })

  test('renders agent messages as safe GFM instead of visible Markdown syntax', () => {
    const container = renderElement(
      <AgentTranscriptItem
        item={{
          id: 'message:1',
          type: 'message',
          role: 'agent',
          messageId: 'message-1',
          text: [
            '## Result',
            '',
            '- **Bold** and [docs](https://example.com)',
            '- ~~Removed~~',
            '',
            '| Name | Value |',
            '| --- | --- |',
            '| Alpha | `1` |',
            '',
            '<img src=x onerror=alert(1)>'
          ].join('\n'),
          skill: null,
          attachments: []
        }}
        onRespondPermission={vi.fn()}
      />
    )

    expect(container.querySelector('h2')?.textContent).toBe('Result')
    expect(container.querySelector('ul strong')?.textContent).toBe('Bold')
    expect(container.querySelector('a')?.textContent).toBe('docs')
    expect(container.querySelector('del')?.textContent).toBe('Removed')
    expect(container.querySelector('table code')?.textContent).toBe('1')
    expect(container.querySelector('img')).toBeNull()
  })

  test('folds consecutive thinking and tool events into one activity group', () => {
    const container = renderElement(
      <AgentTranscript
        status="ready"
        items={[
          thought('thought-1', 'Check the source'),
          tool('tool-1', 'Read main.typ'),
          thought('thought-2', 'Validate the result'),
          tool('tool-2', 'Compile main.typ'),
          {
            id: 'message:answer',
            type: 'message',
            role: 'agent',
            messageId: 'answer',
            text: 'Done.',
            skill: null,
            attachments: []
          }
        ]}
        onRespondPermission={vi.fn()}
      />
    )

    const activity = container.querySelector('.workspaceAgentActivity')
    expect(activity).not.toBeNull()
    expect(activity?.querySelector('summary')?.textContent).toContain('4 steps')
    expect(activity?.querySelectorAll(
      '.workspaceAgentToolCall[data-compact="true"]'
    )).toHaveLength(2)
    expect(container.querySelectorAll('.workspaceAgentThought')).toHaveLength(0)
    expect(container.querySelectorAll(
      '.workspaceAgentMessage[data-role="agent"]'
    )).toHaveLength(1)
  })

  test('renders Markdown in the active streaming thought', () => {
    const container = renderElement(
      <AgentTranscript
        status="running"
        items={[
          thought('thought-1', 'Finished reasoning'),
          thought('thought-2', '**Partial reasoning**')
        ]}
        onRespondPermission={vi.fn()}
      />
    )

    const activity = container.querySelector('.workspaceAgentActivity')
    expect(activity?.getAttribute('data-status')).toBe('running')
    expect(activity).toHaveProperty('open', true)
    expect(activity?.querySelectorAll(
      '.workspaceAgentMarkdown[data-streaming="true"]'
    )).toHaveLength(1)
    expect(activity?.querySelector(
      '.workspaceAgentActivityBody strong'
    )?.textContent).toBe('Partial reasoning')
  })

  test('closes an active process only after the Agent turn settles', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const items = [
      thought('thought-1', 'Inspecting the document'),
      {
        ...tool('tool-1', 'Compile main.typ'),
        status: 'in_progress' as const
      }
    ]

    act(() => {
      root.render(
        <AgentTranscript
          status="running"
          items={items}
          onRespondPermission={vi.fn()}
        />
      )
    })
    expect(container.querySelector('details.workspaceAgentActivity'))
      .toHaveProperty('open', true)

    act(() => {
      root.render(
        <AgentTranscript
          status="ready"
          items={items.map((item) =>
            item.type === 'tool' ? { ...item, status: 'completed' } : item
          )}
          onRespondPermission={vi.fn()}
        />
      )
    })
    expect(container.querySelector('details.workspaceAgentActivity'))
      .toHaveProperty('open', false)
  })

  test('reviews completed mutating tool calls through Workspace History', () => {
    const onShowWorkspaceHistory = vi.fn()
    const historyReviewTarget = {
      rootPath: '/workspace',
      entryId: '2000-bbbbbbbbbbbb',
      filePath: '/workspace/main.typ'
    }
    const container = renderTool({
      status: 'completed',
      kind: 'edit',
      locations: [{ path: '/workspace/main.typ', line: 8 }]
    }, onShowWorkspaceHistory, historyReviewTarget)

    const reviewButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Review changes'
    )
    expect(reviewButton).not.toBeUndefined()

    act(() => reviewButton?.click())
    expect(onShowWorkspaceHistory).toHaveBeenCalledWith(historyReviewTarget)
  })

  test('keeps mutating tools visible outside the collapsed process group', () => {
    const container = renderElement(
      <AgentTranscript
        status="ready"
        items={[
          thought('thought-1', 'Inspect the document'),
          tool('tool-read', 'Read main.typ'),
          {
            ...tool('tool-edit', 'Edit main.typ'),
            kind: 'edit',
            locations: [{ path: '/workspace/main.typ', line: 2 }]
          },
          thought('thought-2', 'Verify the edit')
        ]}
        onRespondPermission={vi.fn()}
      />
    )

    expect(container.querySelectorAll('.workspaceAgentActivity')).toHaveLength(2)
    expect(container.querySelector(
      '.workspaceAgentToolCall[data-impact="mutation"][data-compact="true"]'
    )).toBeNull()
    expect(container.querySelector(
      '.workspaceAgentToolCall[data-impact="mutation"]'
    )?.textContent).toContain('Edit main.typ')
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
  onShowWorkspaceHistory: (target?: {
    rootPath: string
    entryId: string
    filePath: string
  }) => void,
  historyReviewTarget?: {
    rootPath: string
    entryId: string
    filePath: string
  }
): HTMLDivElement {
  return renderElement(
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
      historyReviewTarget={historyReviewTarget}
      onShowWorkspaceHistory={onShowWorkspaceHistory}
    />
  )
}

function renderElement(element: ReactNode): HTMLDivElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => {
    root.render(element)
  })
  return container
}

function thought(id: string, text: string): WorkspaceAgentTranscriptItem {
  return {
    id,
    type: 'message',
    role: 'thought',
    messageId: id,
    text,
    skill: null,
    attachments: []
  }
}

function tool(
  id: string,
  title: string
): Extract<WorkspaceAgentTranscriptItem, { type: 'tool' }> {
  return {
    id,
    type: 'tool',
    toolCallId: id,
    title,
    kind: 'execute',
    status: 'completed',
    locations: []
  }
}
