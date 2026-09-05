// @vitest-environment happy-dom

import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  readWorkspaceAgentConfigPreferences
} from '../../../../../packages/editor/src/workspace-agent/preference'
import { WorkspaceAgentSurface } from '../../../../../packages/editor/src/workspace-agent/runtime'
import {
  chooseWorkspaceAgent,
  createAgentApiFixture,
  createDocumentContext,
  flushAgentPromises,
  openSessionSwitcher,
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

describe('workspace Agent session lifecycle', () => {
  test('updates capability-driven settings without losing the draft', async () => {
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
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => setTextareaValue(textarea, 'Keep this draft'))
    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionConfigSummary'
    )?.click())
    const model = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Model"]'
    )
    act(() => {
      if (!model) return
      model.value = 'deep'
      model.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await vi.waitFor(() =>
      expect(fixture.api.setConfigOption).toHaveBeenCalledWith({
        sessionId: 'agent-1',
        configId: 'model',
        value: 'deep'
      })
    )
    expect(readWorkspaceAgentConfigPreferences('bundled-codex')).toEqual({
      model: 'deep'
    })
    expect(model?.disabled).toBe(true)

    await fixture.emit({
      type: 'config-options',
      options: [{
        id: 'model',
        name: 'Model',
        description: null,
        category: 'model',
        type: 'select',
        currentValue: 'deep',
        options: [{
          type: 'option',
          value: 'deep',
          name: 'Deep',
          description: null
        }]
      }],
      sessionId: 'agent-1',
      sequence: 1
    })

    expect(textarea.value).toBe('Keep this draft')
    expect(container.querySelector<HTMLSelectElement>(
      'select[aria-label="Model"]'
    )?.disabled).toBe(false)
    expect(container.querySelector(
      '.workspaceAgentSessionConfigSummary'
    )?.textContent).toContain('Deep')
  })

  test('keeps multiple live conversations with independent drafts', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (newConversationRequest: number) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        isActive
        isVisible
        newConversationRequest={newConversationRequest}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => root.render(render(0)))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => setTextareaValue(textarea, 'First conversation draft'))

    await act(async () => {
      root.render(render(1))
      await flushAgentPromises()
    })
    await chooseWorkspaceAgent(container)
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledTimes(2))
    expect(fixture.api.close).not.toHaveBeenCalled()
    expect(textarea.value).toBe('')
    act(() => setTextareaValue(textarea, 'Second conversation draft'))

    await fixture.emit({
      type: 'message-chunk',
      role: 'agent',
      messageId: 'background-reply',
      text: 'Finished in the background',
      sessionId: 'agent-1',
      sequence: 1
    })
    expect(container.textContent).not.toContain('Finished in the background')

    openSessionSwitcher(container)
    const sessionOptions = container.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]'
    )
    expect(sessionOptions).toHaveLength(2)
    act(() => sessionOptions[0]?.click())

    expect(textarea.value).toBe('First conversation draft')
    expect(container.textContent).toContain('Finished in the background')

    openSessionSwitcher(container)
    act(() => container.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]'
    )[1]?.click())
    expect(textarea.value).toBe('Second conversation draft')
  })

  test('closes only the chosen conversation and selects its neighbor', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (newConversationRequest: number) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        isActive
        isVisible
        newConversationRequest={newConversationRequest}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => root.render(render(0)))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    await act(async () => {
      root.render(render(1))
      await flushAgentPromises()
    })
    await chooseWorkspaceAgent(container)
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledTimes(2))

    openSessionSwitcher(container)
    const closeButtons = container.querySelectorAll<HTMLButtonElement>(
      '.workspaceAgentSessionClose'
    )
    act(() => closeButtons[1]?.click())
    await vi.waitFor(() => expect(fixture.api.close).toHaveBeenCalledWith({
      sessionId: 'agent-2'
    }))
    expect(container.querySelectorAll('[role="menuitemradio"]')).toHaveLength(1)

    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentSessionClose'
    )?.click())
    await vi.waitFor(() => expect(fixture.api.close).toHaveBeenCalledWith({
      sessionId: 'agent-1'
    }))
    expect(container.textContent).toContain('No open conversations')
  })

  test('freezes document context independently for each conversation', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (activePath: string, newConversationRequest: number) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        documentContext={createDocumentContext({
          entries: [{
            path: 'main.typ',
            name: 'main.typ',
            roles: ['main']
          }, {
            path: activePath,
            name: activePath,
            roles: ['active']
          }]
        })}
        isActive
        isVisible
        newConversationRequest={newConversationRequest}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => root.render(render('chapters/one.typ', 0)))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    await act(async () => {
      root.render(render('chapters/two.typ', 1))
      await flushAgentPromises()
    })
    await chooseWorkspaceAgent(container)
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledTimes(2))
    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/two.typ"]'
    )).not.toBeNull()

    openSessionSwitcher(container)
    act(() => container.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]'
    )[0]?.click())
    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/one.typ"]'
    )).not.toBeNull()
    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/two.typ"]'
    )).toBeNull()
  })

  test('closes every live conversation when the surface unmounts', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (newConversationRequest: number) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        isActive
        isVisible
        newConversationRequest={newConversationRequest}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => root.render(render(0)))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    await act(async () => {
      root.render(render(1))
      await flushAgentPromises()
    })
    await chooseWorkspaceAgent(container)
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledTimes(2))

    act(() => root.unmount())
    roots.splice(roots.indexOf(root), 1)
    expect(fixture.api.close).toHaveBeenCalledWith({ sessionId: 'agent-1' })
    expect(fixture.api.close).toHaveBeenCalledWith({ sessionId: 'agent-2' })
  })

  test('keeps a live session after Strict Mode replays effects', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <StrictMode>
          <WorkspaceAgentSurface
            api={fixture.api}
            workspaceRootPath="/workspace"
            isActive
            isVisible
            newConversationRequest={0}
            onStatusChange={vi.fn()}
          />
        </StrictMode>
      )
      await flushAgentPromises()
    })

    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    expect(container.textContent).not.toContain('No open conversations')
    expect(container.querySelector('textarea')?.disabled).toBe(false)
  })
})
