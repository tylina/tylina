// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentPicker
} from '../../../../../packages/editor/src/workspace-agent/agent-picker'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('WorkspaceAgentPicker', () => {
  test('keeps configuration available when no ACP Agent is installed', () => {
    const onManageConnections = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(
      <WorkspaceAgentPicker
        state={{
          status: 'ready',
          error: null,
          catalog: { defaultAgentId: null, agents: [] },
          refresh: () => undefined
        }}
        defaultAgentId={null}
        isStarting={false}
        onRefresh={() => undefined}
        onSelect={() => undefined}
        onManageConnections={onManageConnections}
        onClose={() => undefined}
      />
    ))

    expect(container.textContent).toContain(
      'No ACP Agent is currently available.'
    )
    expect(container.textContent).toContain('Add or manage ACP Agent')
    act(() => {
      container.querySelector<HTMLButtonElement>(
        '.workspaceAgentPickerManage'
      )?.click()
    })
    expect(onManageConnections).toHaveBeenCalledOnce()
  })

  test('keeps configured ACP management next to Agent selection', () => {
    const onManageConnections = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(
      <WorkspaceAgentPicker
        state={{
          status: 'ready',
          error: null,
          catalog: {
            defaultAgentId: 'bundled-codex',
            agents: [{
              id: 'bundled-codex',
              name: 'Codex',
              description: null,
              source: 'bundled',
              launchHint: null
            }, {
              id: 'configured-local',
              name: 'Local ACP',
              description: null,
              source: 'configured',
              launchHint: 'local-acp --stdio'
            }]
          },
          refresh: () => undefined
        }}
        defaultAgentId="bundled-codex"
        isStarting={false}
        onRefresh={() => undefined}
        onSelect={() => undefined}
        onManageConnections={onManageConnections}
        onClose={() => undefined}
      />
    ))

    expect(container.textContent).toContain('Local ACP')
    expect(container.textContent).toContain('Configured in Settings')
    expect(container.textContent).toContain('ACP setup guide')
    expect(container.querySelector<HTMLAnchorElement>(
      '.workspaceAgentPickerDocs'
    )?.href).toBe('https://tylina.github.io/docs/acp/')
    act(() => {
      container.querySelector<HTMLButtonElement>(
        '.workspaceAgentPickerManage'
      )?.click()
    })
    expect(onManageConnections).toHaveBeenCalledOnce()
  })
})


test('browser creation chooses a harness and an independent connection before starting', () => {
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container); roots.push(root)
  const onSelect = vi.fn()
  act(() => root.render(<WorkspaceAgentPicker state={{ status: 'ready', error: null, refresh() {}, catalog: {
    defaultAgentId: 'connection-a', harnesses: [{ id: 'pi', name: 'Pi', description: 'Pi runtime' }, { id: 'ai-sdk', name: 'AI SDK', description: 'AI SDK runtime' }],
    agents: [{ id: 'connection-a', name: 'Account A', description: 'Model A', source: 'configured', launchHint: null },
      { id: 'connection-b', name: 'Account B', description: 'Model B', source: 'configured', launchHint: null }]
  } }} defaultAgentId="connection-a" isStarting={false} onRefresh={() => {}} onSelect={onSelect} onClose={() => {}} modelConnections />))
  expect(onSelect).not.toHaveBeenCalled()
  const connection = container.querySelector('select')!
  expect(connection.value).toBe('connection-a')
  act(() => { connection.value = 'connection-b'; connection.dispatchEvent(new Event('change', { bubbles: true })) })
  act(() => container.querySelector<HTMLButtonElement>('[data-harness-id="ai-sdk"]')!.click())
  expect(onSelect).toHaveBeenCalledWith('connection-b', 'ai-sdk')
})
