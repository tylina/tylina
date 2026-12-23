// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentPicker
} from '../../src/workspace-agent/agent-picker'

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

  test('shows the native Pi setup as the first selectable row before any model connection exists', () => {
    const onManageConnections = vi.fn(), onSelect = vi.fn()
    const container = document.createElement('div'); document.body.append(container)
    const root = createRoot(container); roots.push(root)
    act(() => root.render(<WorkspaceAgentPicker state={{ status: 'ready', error: null, refresh() {}, catalog: {
      defaultAgentId: null,
      agents: [{ id: 'codex', name: 'Codex', kind: 'process', source: 'bundled', description: null, launchHint: null }]
    } }} defaultAgentId={null} isStarting={false} onRefresh={() => {}} onClose={() => {}}
      onSelect={onSelect} onManageConnections={onManageConnections} nativeModelConnections />))
    const rows = container.querySelectorAll<HTMLButtonElement>('.workspaceAgentPickerChoice')
    expect(rows[0].dataset.agentSetup).toBe('pi')
    expect(rows[0].textContent).toContain('Pi Agent')
    expect(rows[0].textContent).toContain('API key')
    expect(document.activeElement).toBe(rows[0])
    expect(rows[1].dataset.agentId).toBe('codex')
    act(() => rows[0].click())
    expect(onManageConnections).toHaveBeenCalledOnce()
    expect(onSelect).not.toHaveBeenCalled()
    act(() => rows[1].click())
    expect(onSelect).toHaveBeenCalledWith('codex')
  })

  test('groups actual Pi connections before external ACP, keeps setup and selection separate', () => {
    const onManageConnections = vi.fn(), onSelect = vi.fn()
    const container = document.createElement('div'); document.body.append(container)
    const root = createRoot(container); roots.push(root)
    act(() => root.render(<WorkspaceAgentPicker state={{ status: 'ready', error: null, refresh() {}, catalog: {
      defaultAgentId: 'codex',
      agents: [{ id: 'codex', name: 'Codex', kind: 'process', source: 'bundled', description: null, launchHint: null },
        { id: 'pi-1', name: 'Pi · My model', kind: 'model', source: 'bundled', description: 'model', launchHint: null }]
    } }} defaultAgentId="codex" isStarting={false} onRefresh={() => {}} onClose={() => {}}
      onSelect={onSelect} onManageConnections={onManageConnections} nativeModelConnections />))
    const rows = container.querySelectorAll<HTMLButtonElement>('.workspaceAgentPickerChoice')
    expect(rows[0].dataset.agentId).toBe('pi-1')
    expect(rows[1].dataset.agentSetup).toBe('pi')
    expect(rows[2].dataset.agentId).toBe('codex')
    // A user's explicit external default is retained, not silently rewritten.
    expect(document.activeElement).toBe(rows[2])
    act(() => rows[0].click())
    expect(onSelect).toHaveBeenCalledWith('pi-1')
    expect(onManageConnections).not.toHaveBeenCalled()
    act(() => rows[1].click())
    expect(onManageConnections).toHaveBeenCalledOnce()
  })
})


test('browser creation starts the selected model connection without a harness step', () => {
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container); roots.push(root)
  const onSelect = vi.fn()
  act(() => root.render(<WorkspaceAgentPicker state={{ status: 'ready', error: null, refresh() {}, catalog: {
    defaultAgentId: 'connection-a',
    agents: [{ id: 'connection-a', name: 'Account A', description: 'Model A', source: 'configured', launchHint: null },
      { id: 'connection-b', name: 'Account B', description: 'Model B', source: 'configured', launchHint: null }]
  } }} defaultAgentId="connection-a" isStarting={false} onRefresh={() => {}} onSelect={onSelect} onClose={() => {}} modelConnections />))
  expect(onSelect).not.toHaveBeenCalled()
  expect(container.querySelector('[data-harness-id]')).toBeNull()
  expect(container.querySelector('select')).toBeNull()
  act(() => container.querySelector<HTMLButtonElement>('[data-agent-id="connection-b"]')!.click())
  expect(onSelect).toHaveBeenCalledWith('connection-b')
})
