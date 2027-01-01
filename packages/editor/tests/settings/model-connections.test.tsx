// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { ModelConnectionSettings } from '../../src/settings/model-connections'
import type { AgentModelConnection, AgentModelConnectionsApi } from '@tylina/editor-host/agent-models'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test('an existing model connection defaults to Chat Completions and can save Responses without reentering its key', async () => {
  const entry: AgentModelConnection = { id: 'fixture-connection', name: 'Organization', baseUrl: 'https://models.example/v1/',
    model: 'fixture-model', images: true, thinking: 'default', keyStorage: 'tab', hasKey: true, archived: false }
  const api: AgentModelConnectionsApi = { list: vi.fn(async () => [entry]),
    models: vi.fn(async () => [entry.model]), save: vi.fn(async () => ({ ...entry, apiProtocol: 'responses' as const })),
    remove: vi.fn(), forgetKey: vi.fn(), onChanged: vi.fn(() => () => undefined) }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<ModelConnectionSettings api={api} defaultId={entry.id} onSelect={() => undefined} />))
    const edit = container.querySelector<HTMLButtonElement>('button[aria-label="Edit connection: Organization"]')
    expect(edit).toBeTruthy()
    await act(async () => edit!.click())
    const protocol = Array.from(container.querySelectorAll<HTMLSelectElement>('select')).find((select) =>
      Array.from(select.options).some((option) => option.value === 'responses'))
    expect(protocol?.value).toBe('chat-completions')
    await act(async () => {
      protocol!.value = 'responses'
      protocol!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(api.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: entry.id, apiProtocol: 'responses', apiKey: undefined
    }))
    expect(api.models).toHaveBeenCalledWith(expect.objectContaining({ baseUrl: entry.baseUrl, apiKey: undefined }), expect.any(AbortSignal))
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

test('desktop uses the existing model form with native key storage choices', async () => {
  const api: AgentModelConnectionsApi = { list: vi.fn(async () => []), models: vi.fn(), save: vi.fn(),
    remove: vi.fn(), forgetKey: vi.fn(), onChanged: vi.fn(() => () => undefined) }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<ModelConnectionSettings api={api} defaultId={null} onSelect={() => undefined} native />))
    await act(async () => container.querySelector<HTMLButtonElement>('.modelConnections > header button')!.click())
    const storage = Array.from(container.querySelectorAll<HTMLSelectElement>('select')).find(select =>
      Array.from(select.options).some(option => option.value === 'device'))
    expect(storage?.value).toBe('session')
    expect(Array.from(storage!.options).map(option => option.value)).toEqual(['session', 'device'])
    expect(container.textContent).toContain('without installing a CLI')
  } finally { await act(async () => root.unmount()); container.remove() }
})
