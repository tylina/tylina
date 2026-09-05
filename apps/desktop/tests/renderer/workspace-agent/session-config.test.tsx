// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentSessionConfig,
  createConfigSummary
} from '../../../../../packages/editor/src/workspace-agent/session-config'
import type {
  WorkspaceAgentSessionConfigOption
} from '@tylina/editor-host/workspace-agent'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace agent session configuration', () => {
  test('summarizes model, mode, and effort without crowding the composer', () => {
    expect(createConfigSummary(configOptions)).toBe('Deep · Agent · High')
  })

  test('opens all agent-provided controls and forwards typed changes', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const onChange = vi.fn()
    act(() => root.render(
      <WorkspaceAgentSessionConfig
        agentName="Codex"
        options={configOptions}
        disabled={false}
        pendingOptionId={null}
        onChange={onChange}
      />
    ))

    const trigger = container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionConfigSummary'
    )
    act(() => trigger?.click())
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    expect(container.querySelectorAll('select')).toHaveLength(3)
    expect(container.querySelectorAll('[role="switch"]')).toHaveLength(1)

    const model = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Model"]'
    )
    act(() => {
      if (!model) return
      model.value = 'balanced'
      model.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith('model', 'balanced')

    const fast = container.querySelector<HTMLButtonElement>('[role="switch"]')
    act(() => fast?.click())
    expect(onChange).toHaveBeenCalledWith('fast', true)

    act(() => document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true
    })))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  test('locks dependent controls while the agent recomputes configuration', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => root.render(
      <WorkspaceAgentSessionConfig
        agentName="Codex"
        options={configOptions}
        disabled={false}
        pendingOptionId="model"
        onChange={vi.fn()}
      />
    ))
    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionConfigSummary'
    )?.click())

    expect([...container.querySelectorAll<
      HTMLSelectElement | HTMLButtonElement
    >('.workspaceAgentSessionConfigList select, [role="switch"]')].every(
      (control) => control.disabled
    )).toBe(true)
    expect(container.querySelector('[data-pending="true"]')).not.toBeNull()
  })
})

const configOptions: WorkspaceAgentSessionConfigOption[] = [{
  id: 'mode',
  name: 'Mode',
  description: 'Approval and sandboxing preset',
  category: 'mode',
  type: 'select',
  currentValue: 'agent',
  options: [{
    type: 'option',
    value: 'agent',
    name: 'Agent',
    description: null
  }]
}, {
  id: 'model',
  name: 'Model',
  description: 'Model for this session',
  category: 'model',
  type: 'select',
  currentValue: 'deep',
  options: [{
    type: 'group',
    id: 'recommended',
    name: 'Recommended',
    options: [{
      value: 'balanced',
      name: 'Balanced',
      description: null
    }, {
      value: 'deep',
      name: 'Deep',
      description: null
    }]
  }]
}, {
  id: 'effort',
  name: 'Reasoning effort',
  description: null,
  category: 'thought_level',
  type: 'select',
  currentValue: 'high',
  options: [{
    type: 'option',
    value: 'high',
    name: 'High',
    description: null
  }]
}, {
  id: 'fast',
  name: 'Fast mode',
  description: 'Faster responses',
  category: 'model_config',
  type: 'boolean',
  currentValue: false
}]
