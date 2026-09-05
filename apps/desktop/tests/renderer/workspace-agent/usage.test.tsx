// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentUsageIndicator
} from '../../../../../packages/editor/src/workspace-agent/usage'
import {
  WorkspaceAgentSurface
} from '../../../../../packages/editor/src/workspace-agent/runtime'
import { createAgentApiFixture } from './runtime-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace agent usage indicator', () => {
  test('keeps exact context and cumulative cost behind a compact summary', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => root.render(
      <WorkspaceAgentUsageIndicator
        usage={{
          used: 53_000,
          size: 200_000,
          cost: { amount: 0.045, currency: 'USD' }
        }}
      />
    ))

    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-agent-usage-trigger]'
    )
    expect(trigger?.textContent).toContain('27%')
    expect(trigger?.getAttribute('aria-label')).toContain(
      '53,000 / 200,000 tokens'
    )

    act(() => trigger?.click())
    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain('Context window')
    expect(dialog?.textContent).toContain('53K / 200K')
    expect(dialog?.textContent).toContain('147,000')
    expect(dialog?.textContent).toContain('USD 0.045')

    act(() => document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true
    })))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  test('shows safe token state when the Agent reports no context size', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => root.render(
      <WorkspaceAgentUsageIndicator
        usage={{ used: 12_000, size: 0, cost: null }}
      />
    ))

    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-agent-usage-trigger]'
    )
    expect(trigger?.textContent).toContain('12K')
    expect(trigger?.getAttribute('aria-label')).toContain('12,000 tokens used')
  })

  test('appears only after the active Agent reports session usage', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    await act(async () => root.render(
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        isActive
        isVisible
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    ))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    expect(container.querySelector('[data-agent-usage-trigger]')).toBeNull()

    await fixture.emit({
      type: 'usage',
      usage: {
        used: 90_000,
        size: 100_000,
        cost: null
      },
      sessionId: 'agent-1',
      sequence: 1
    })

    const trigger = container.querySelector('[data-agent-usage-trigger]')
    expect(trigger?.textContent).toContain('90%')
    expect(trigger?.closest('[data-level="critical"]')).not.toBeNull()
  })

  test('shares one composer popover layer with session settings', async () => {
    const fixture = createAgentApiFixture([{
      id: 'model',
      name: 'Model',
      description: null,
      category: 'model',
      type: 'select',
      currentValue: 'fast',
      options: [{
        type: 'option',
        value: 'fast',
        name: 'Fast',
        description: null
      }]
    }])
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    await act(async () => root.render(
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        isActive
        isVisible
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    ))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    await fixture.emit({
      type: 'usage',
      usage: { used: 20_000, size: 100_000, cost: null },
      sessionId: 'agent-1',
      sequence: 1
    })

    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionConfigSummary'
    )?.click())
    expect(container.querySelector('.workspaceAgentSessionConfigPopover'))
      .not.toBeNull()

    act(() => container.querySelector<HTMLButtonElement>(
      '[data-agent-usage-trigger]'
    )?.click())
    expect(container.querySelector('.workspaceAgentSessionConfigPopover'))
      .toBeNull()
    expect(container.querySelector('.workspaceAgentUsagePopover'))
      .not.toBeNull()
  })
})
