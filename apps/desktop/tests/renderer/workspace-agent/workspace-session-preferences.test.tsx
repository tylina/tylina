// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  persistWorkspaceAgentConfigPreference
} from '../../../../../packages/editor/src/workspace-agent/preference'
import { WorkspaceAgentSurface } from '../../../../../packages/editor/src/workspace-agent/runtime'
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

describe('workspace Agent session preferences', () => {
  test('switches to an independent conversation with the workspace', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (workspaceRootPath: string) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath={workspaceRootPath}
        workspaceAttachmentCandidates={[{
          name: 'main.typ',
          path: 'main.typ',
          entryKind: 'file'
        }]}
        isActive
        isVisible
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => root.render(render('/workspace')))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => setTextareaValue(textarea, 'First workspace draft'))
    act(() => root.render(render('/other-workspace')))

    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledTimes(2))
    expect(fixture.api.create).toHaveBeenLastCalledWith(expect.objectContaining({
      workspaceRootPath: '/other-workspace'
    }))
    expect(textarea.value).toBe('')
    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>(
      'button[aria-label="Attach workspace item"]'
    )?.disabled).toBe(false))

    act(() => root.render(render('/workspace')))
    expect(textarea.value).toBe('First workspace draft')
    expect(fixture.api.create).toHaveBeenCalledTimes(2)
  })

  test('restores Tylina configuration preferences into a new session', async () => {
    persistWorkspaceAgentConfigPreference(
      'bundled-codex',
      'model',
      'deep'
    )
    const fixture = createAgentApiFixture([{
      id: 'model',
      name: 'Model',
      description: null,
      category: 'model',
      type: 'select',
      currentValue: 'balanced',
      options: [{
        type: 'option',
        value: 'balanced',
        name: 'Balanced',
        description: null
      }, {
        type: 'option',
        value: 'deep',
        name: 'Deep',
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

    await vi.waitFor(() =>
      expect(fixture.api.setConfigOption).toHaveBeenCalledWith({
        sessionId: 'agent-1',
        configId: 'model',
        value: 'deep'
      })
    )
  })
})
