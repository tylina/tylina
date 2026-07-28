// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentSurface
} from '../../../src/renderer/src/workspace-agent/runtime'
import {
  createAgentApiFixture,
  setTextareaValue
} from './runtime-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('workspace agent command picker', () => {
  test('discovers, filters, and drafts advertised commands without auto-sending', async () => {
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

    await fixture.emit({
      type: 'commands',
      commands: [{
        name: 'status',
        description: 'Show session status.',
        inputHint: null
      }, {
        name: 'review',
        description: 'Review the current document.',
        inputHint: 'optional instructions'
      }, {
        name: '$touying',
        description: 'Create Touying slides.',
        inputHint: 'topic'
      }],
      sessionId: 'agent-1',
      sequence: 1
    })

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-agent-command-trigger]'
    )
    expect(trigger?.getAttribute('aria-label')).toBe('Browse Agent commands')

    act(() => trigger?.click())
    expect(textarea.value).toBe('/')
    expect(container.querySelector('[data-agent-command-picker]')).not.toBeNull()
    expect(container.textContent).toContain('Commands and skills')
    expect(container.querySelectorAll('[data-agent-command-name]')).toHaveLength(3)

    act(() => setTextareaValue(textarea, '/rev'))
    expect(container.querySelectorAll('[data-agent-command-name]')).toHaveLength(1)
    expect(container.textContent).toContain('optional instructions')

    act(() => setTextareaValue(textarea, '/'))
    act(() => textarea.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true
    })))
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    expect(textarea.value).toBe('/review ')
    expect(container.querySelector('[data-agent-command-picker]')).toBeNull()
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    act(() => {
      setTextareaValue(textarea, '/review focus on structure')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: '/review focus on structure'
    }))
  })

  test('treats command updates as complete snapshots and preserves normal drafts', async () => {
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
    await fixture.emit({
      type: 'commands',
      commands: [{
        name: 'status',
        description: 'Show session status.',
        inputHint: null
      }],
      sessionId: 'agent-1',
      sequence: 1
    })

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => setTextareaValue(textarea, 'Keep this draft'))
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-agent-command-trigger]'
    )
    expect(trigger?.disabled).toBe(true)
    expect(textarea.value).toBe('Keep this draft')

    await fixture.emit({
      type: 'commands',
      commands: [],
      sessionId: 'agent-1',
      sequence: 2
    })
    expect(container.querySelector('[data-agent-command-trigger]')).toBeNull()
    expect(textarea.value).toBe('Keep this draft')
  })
})
