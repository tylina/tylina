// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'

import type { WorkspaceAgentApi } from '@tylina/editor-host/workspace-agent'
import { WorkspaceAgentSessionLogAction } from '../../src/workspace-agent/session-log-action'

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

test('downloads the active browser Agent session log', async () => {
  const downloadSessionLog = vi.fn(async () => undefined)
  const container = render({ downloadSessionLog })
  const button = container.querySelector<HTMLButtonElement>('button')

  expect(button?.getAttribute('aria-label')).toBe('Download session log')
  await act(async () => button?.click())

  expect(downloadSessionLog).toHaveBeenCalledWith({ sessionId: 'session-1' })
})

test('hides the action when the host does not support local log export', () => {
  const container = render({})
  expect(container.querySelector('button')).toBeNull()
})

test('reports a local download failure without changing the conversation', async () => {
  const downloadSessionLog = vi.fn(async () => {
    throw new Error('Download blocked')
  })
  const onError = vi.fn()
  const container = render({ downloadSessionLog }, onError)

  await act(async () => container.querySelector<HTMLButtonElement>('button')?.click())

  expect(onError).toHaveBeenCalledWith(
    'Could not download the session log: Download blocked'
  )
})

function render(
  api: Pick<WorkspaceAgentApi, 'downloadSessionLog'>,
  onError = vi.fn()
): HTMLDivElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => root.render(
    <WorkspaceAgentSessionLogAction
      api={api}
      sessionId="session-1"
      onError={onError}
    />
  ))
  return container
}
