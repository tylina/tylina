// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceAgentSurface } from '../../../src/renderer/src/workspace-agent/runtime'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentEvent
} from '../../../src/shared/workspace-agent'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace agent runtime', () => {
  test('submits prompts and renders streamed tools and permission choices', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value'
      )?.set
      valueSetter?.call(textarea, 'Improve this document')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Improve this document'
    }))

    await fixture.emit({
      type: 'session-state',
      status: 'running',
      error: null,
      stopReason: null,
      sessionId: 'agent-1',
      sequence: 1
    })
    expect(textarea.disabled).toBe(false)
    expect(container.querySelector<HTMLButtonElement>(
      'button[aria-label="Stop"]'
    )).not.toBeNull()

    await fixture.emit({
      type: 'message-chunk',
      role: 'agent',
      messageId: 'answer-1',
      text: 'I will update it.',
      sessionId: 'agent-1',
      sequence: 2
    })
    await fixture.emit({
      type: 'tool-call',
      toolCallId: 'tool-1',
      title: 'Edit main.typ',
      kind: 'edit',
      status: 'in_progress',
      locations: [{ path: '/workspace/main.typ', line: 8 }],
      sessionId: 'agent-1',
      sequence: 3
    })
    await fixture.emit({
      type: 'permission',
      requestId: 'permission-1',
      toolCallId: 'tool-1',
      title: 'Edit main.typ',
      kind: 'edit',
      options: [{ id: 'allow', name: 'Allow once', kind: 'allow_once' }],
      sessionId: 'agent-1',
      sequence: 4
    })

    expect(container.textContent).toContain('I will update it.')
    expect(container.textContent).toContain('main.typ:8')
    const allow = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Allow once'
    ) as HTMLButtonElement
    act(() => allow.click())
    await vi.waitFor(() => expect(fixture.api.respondPermission).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      requestId: 'permission-1',
      optionId: 'allow'
    }))
    expect(container.textContent).toContain('Answered')
  })

  test('keeps a source-backed selection visible until its prompt is accepted', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const context = {
      kind: 'selection' as const,
      filePath: 'chapters/main.typ',
      startLine: 8,
      endLine: 10,
      source: '#stack[\n  Selected\n]'
    }

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          isActive
          isVisible
          newConversationRequest={0}
          contextRequest={{ id: 1, context }}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    expect(container.textContent).toContain('main.typ · lines 8–10')
    expect(container.textContent).toContain('#stack[')

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value'
      )?.set
      valueSetter?.call(textarea, 'Explain and simplify this')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Explain and simplify this',
      context
    }))
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()

    await fixture.emit({
      type: 'user-message',
      text: 'Explain and simplify this',
      context: {
        kind: 'selection',
        filePath: 'chapters/main.typ',
        startLine: 8,
        endLine: 10,
        characterCount: context.source.length
      },
      sessionId: 'agent-1',
      sequence: 1
    })
    expect(container.querySelector('.workspaceAgentMessageContext')?.textContent)
      .toContain('main.typ · lines 8–10')
  })
})

function createAgentApiFixture(): {
  api: WorkspaceAgentApi
  emit(event: WorkspaceAgentEvent): Promise<void>
} {
  let onEvent: ((event: WorkspaceAgentEvent) => void) | null = null
  const api: WorkspaceAgentApi = {
    create: vi.fn(async ({ workspaceRootPath }) => ({
      id: 'agent-1',
      title: 'Codex',
      cwd: workspaceRootPath,
      agentName: 'Codex',
      protocolVersion: 1,
      status: 'ready' as const,
      authMethods: []
    })),
    authenticate: vi.fn(async () => undefined),
    prompt: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    respondPermission: vi.fn(async () => undefined),
    onEvent: vi.fn((handler) => {
      onEvent = handler
      return () => {
        onEvent = null
      }
    }),
    onShow: vi.fn(() => () => undefined)
  }
  return {
    api,
    async emit(event) {
      await act(async () => {
        onEvent?.(event)
        await new Promise((resolve) => window.requestAnimationFrame(resolve))
      })
    }
  }
}
