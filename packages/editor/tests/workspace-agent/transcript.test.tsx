// @vitest-environment happy-dom

import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AgentTranscript,
  AgentTranscriptItem
} from '../../src/workspace-agent/transcript'
import type {
  WorkspaceAgentTranscriptItem
} from '../../src/workspace-agent/model'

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
    expect(activity?.querySelector('summary')?.textContent).toContain('Tool calls: 2')
    expect(activity?.querySelectorAll(
      '.workspaceAgentToolCall[data-compact="true"]'
    )).toHaveLength(2)
    expect(container.querySelectorAll('.workspaceAgentThought')).toHaveLength(0)
    expect(container.querySelectorAll(
      '.workspaceAgentMessage[data-role="agent"]'
    )).toHaveLength(1)
  })

  test('keeps the active streaming thought collapsed behind a stable one-line summary', () => {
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
    const thoughts = Array.from(activity?.querySelectorAll<HTMLDetailsElement>(
      '.workspaceAgentActivityThought'
    ) ?? [])
    expect(thoughts.at(-1)?.open).toBe(false)
    expect(thoughts.at(-1)?.querySelector(
      '.workspaceAgentActivityThoughtSummary'
    )?.textContent).toBe('**Partial reasoning**')
    expect(thoughts.at(-1)?.querySelector('.workspaceAgentActivityThoughtBody'))
      .toBeNull()
    expect(activity?.querySelector('.workspaceAgentActivityBody strong'))
      .toBeNull()
  })

  test('preserves an explicitly expanded thought while more reasoning streams', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const renderThought = (text: string): void => {
      root.render(
        <AgentTranscript
          status="running"
          items={[thought('thought-1', text)]}
          onRespondPermission={vi.fn()}
        />
      )
    }

    act(() => renderThought('Inspecting the document'))
    const disclosure = container.querySelector<HTMLDetailsElement>(
      '.workspaceAgentActivityThought'
    )
    act(() => disclosure?.querySelector('summary')?.click())
    expect(disclosure?.open).toBe(true)

    act(() => renderThought('Inspecting the document\nChecking references'))
    expect(container.querySelector('.workspaceAgentActivityThought')).toBe(disclosure)
    expect(disclosure?.open).toBe(true)
    expect(disclosure?.querySelector('.workspaceAgentActivityThoughtBody')?.textContent)
      .toBe('Inspecting the document\nChecking references')
  })

  test('keeps completed thoughts compact until their row is expanded', () => {
    const container = renderElement(
      <AgentTranscript
        status="ready"
        items={[
          thought('thought-1', 'Inspecting\n\n**Full reasoning detail**')
        ]}
        onRespondPermission={vi.fn()}
      />
    )
    const activity = container.querySelector<HTMLDetailsElement>(
      '.workspaceAgentActivity'
    )
    const thoughtDisclosure = container.querySelector<HTMLDetailsElement>(
      '.workspaceAgentActivityThought'
    )

    expect(activity?.open).toBe(false)
    expect(thoughtDisclosure?.open).toBe(false)
    act(() => {
      if (activity) activity.open = true
      thoughtDisclosure?.querySelector('summary')?.click()
    })
    expect(thoughtDisclosure?.open).toBe(true)
    expect(thoughtDisclosure?.querySelector(
      '.workspaceAgentActivityThoughtBody'
    )?.textContent).toBe('Inspecting\n\n**Full reasoning detail**')
    expect(thoughtDisclosure?.querySelector('strong')).toBeNull()
  })

  test('keeps an activity DOM node and browser selection while steps append', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const renderItems = (items: WorkspaceAgentTranscriptItem[]): void => {
      root.render(
        <AgentTranscript
          status="ready"
          items={items}
          onRespondPermission={vi.fn()}
        />
      )
    }
    act(() => renderItems([thought('thought-1', 'Stable reasoning')]))
    const activity = container.querySelector<HTMLDetailsElement>(
      '.workspaceAgentActivity'
    )
    const thoughtDisclosure = container.querySelector<HTMLDetailsElement>(
      '.workspaceAgentActivityThought'
    )
    act(() => {
      activity?.querySelector<HTMLElement>(':scope > summary')?.click()
      thoughtDisclosure?.querySelector('summary')?.click()
    })
    const thoughtBody = container.querySelector(
      '.workspaceAgentActivityThoughtBody'
    )
    const range = document.createRange()
    range.selectNodeContents(thoughtBody as Node)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)

    act(() => renderItems([
      thought('thought-1', 'Stable reasoning'),
      tool('tool-1', 'Compile main.typ')
    ]))

    expect(container.querySelector('.workspaceAgentActivity')).toBe(activity)
    expect(window.getSelection()?.toString()).toBe('Stable reasoning')
  })

  test('freezes streamed message DOM while the user selects its text', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const renderText = (text: string): void => {
      root.render(
        <AgentTranscript
          status="running"
          items={[agentMessage('message-1', text)]}
          onRespondPermission={vi.fn()}
        />
      )
    }
    act(() => renderText('Selectable response'))
    const transcript = container.querySelector(
      '.workspaceAgentTranscriptItems'
    ) as HTMLElement
    const response = container.querySelector(
      '.workspaceAgentMarkdown'
    ) as HTMLElement

    act(() => {
      transcript.dispatchEvent(new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0
      }))
    })
    const range = document.createRange()
    range.selectNodeContents(response)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    act(() => document.dispatchEvent(new Event('selectionchange')))
    act(() => renderText('Selectable response with streamed suffix'))

    expect(response.textContent).toBe('Selectable response')
    expect(window.getSelection()?.toString()).toBe('Selectable response')

    window.getSelection()?.removeAllRanges()
    act(() => window.dispatchEvent(new Event('pointerup')))
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 70))
    })
    expect(container.querySelector('.workspaceAgentMarkdown')?.textContent)
      .toBe('Selectable response with streamed suffix')
  })

  test('copies a completed Agent response as its raw Markdown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    const source = '## Result\n\n**Keep the source syntax**'
    const container = renderElement(
      <AgentTranscriptItem
        item={agentMessage('message-1', source)}
        onRespondPermission={vi.fn()}
      />
    )
    const copyButton = container.querySelector<HTMLButtonElement>(
      '[data-agent-message-actions] button'
    )

    await act(async () => copyButton?.click())

    expect(writeText).toHaveBeenCalledWith(source)
    expect(copyButton?.getAttribute('aria-label')).toBe('Response copied')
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

  test('preserves a user-expanded completed process across unrelated renders', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const items = [thought('thought-1', 'Stable completed reasoning')]

    act(() => {
      root.render(
        <AgentTranscript
          status="ready"
          items={items}
          onRespondPermission={vi.fn()}
        />
      )
    })
    const activity = container.querySelector<HTMLDetailsElement>(
      'details.workspaceAgentActivity'
    )
    act(() => activity?.querySelector('summary')?.click())
    expect(activity?.open).toBe(true)

    act(() => {
      root.render(
        <AgentTranscript
          status="ready"
          items={[...items]}
          onRespondPermission={vi.fn()}
        />
      )
    })
    expect(container.querySelector('details.workspaceAgentActivity'))
      .toBe(activity)
    expect(activity?.open).toBe(true)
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

function agentMessage(
  id: string,
  text: string
): WorkspaceAgentTranscriptItem {
  return {
    id,
    type: 'message',
    role: 'agent',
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
