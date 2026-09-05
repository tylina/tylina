// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceAgentSurface } from '../../../../../packages/editor/src/workspace-agent/runtime'
import {
  createWorkspaceInternalDragData
} from '../../../../../packages/editor/src/workspace/file-tree-model'
import {
  persistPreferredWorkspaceAgentId
} from '../../../../../packages/editor/src/workspace-agent/preference'
import type {
  WorkspaceAgentSessionDescriptor
} from '@tylina/editor-host/workspace-agent'
import {
  createAgentApiFixture,
  createDocumentContext,
  dispatchWorkspaceDrop,
  flushAgentPromises,
  setTextareaValue
} from './runtime-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('workspace agent runtime', () => {
  test('asks for an explicit Agent choice before starting the first session', async () => {
    persistPreferredWorkspaceAgentId(null)
    const fixture = createAgentApiFixture([], { persistDefaultAgent: false })
    const onManageAgentConnections = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          onManageAgentConnections={onManageAgentConnections}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
      await flushAgentPromises()
    })

    await vi.waitFor(() => expect(container.querySelector(
      '.workspaceAgentPicker'
    )).not.toBeNull())
    expect(fixture.api.create).not.toHaveBeenCalled()
    expect(container.textContent).toContain('ACP setup guide')

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-agent-id="bundled-codex"]'
      )?.click()
      await flushAgentPromises()
    })
    expect(fixture.api.create).toHaveBeenCalledWith({
      workspaceRootPath: '/workspace',
      agentId: 'bundled-codex'
    })
  })

  test('settles initial prompt focus before later frames can return to Document', async () => {
    const fixture = createAgentApiFixture()
    const documentInput = document.createElement('textarea')
    documentInput.className = 'documentInputBridge'
    const container = document.createElement('div')
    document.body.append(documentInput, container)
    documentInput.focus()
    const root = createRoot(container)
    roots.push(root)
    const frameCallbacks: FrameRequestCallback[] = []
    const requestAnimationFrame = vi.spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        frameCallbacks.push(callback)
        return frameCallbacks.length
      })

    try {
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
        await flushAgentPromises()
      })
      await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

      const prompt = container.querySelector(
        '.workspaceAgentComposer textarea'
      )
      expect(document.activeElement).toBe(prompt)

      documentInput.focus()
      act(() => {
        for (const callback of frameCallbacks.splice(0)) callback(performance.now())
      })

      expect(document.activeElement).toBe(documentInput)
    } finally {
      requestAnimationFrame.mockRestore()
    }
  })

  test('keeps automatic selection context removable and never auto-sends it', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const firstContext = {
      key: 'selection:0:0-5',
      attachment: {
        kind: 'selection' as const,
        filePath: 'main.typ',
        startLine: 1,
        endLine: 1,
        source: 'First'
      }
    }
    const render = (automaticContext = firstContext) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        automaticContext={automaticContext}
        isActive
        isVisible
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => {
      root.render(render())
      await flushAgentPromises()
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    expect(container.textContent).toContain('main.typ · line 1')
    expect(container.textContent).toContain('First')
    expect(container.textContent).toContain('Work with an agent')
    expect(container.textContent).not.toContain('Selection attached')
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentComposerContext button'
    )?.click())
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()
    act(() => root.render(render()))
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()

    const secondContext = {
      key: 'selection:0:6-12',
      attachment: {
        ...firstContext.attachment,
        source: 'Second'
      }
    }
    act(() => root.render(render(secondContext)))
    expect(container.textContent).toContain('Second')
    expect(container.textContent).toContain('Work with an agent')
    expect(container.textContent).not.toContain('Selection attached')
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      setTextareaValue(textarea, 'Explain this')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Explain this',
      attachments: [secondContext.attachment]
    }))
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()
  })

  test('supports explicit prompt undo and redo shortcuts', async () => {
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
      await flushAgentPromises()
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      setTextareaValue(textarea, 'First')
      setTextareaValue(textarea, 'First draft')
    })
    expect(textarea.value).toBe('First draft')

    act(() => textarea.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'z',
      metaKey: true
    })))
    expect(textarea.value).toBe('')

    act(() => textarea.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'z',
      metaKey: true,
      shiftKey: true
    })))
    expect(textarea.value).toBe('First draft')
  })

  test('starts new sessions with the available preferred Agent', async () => {
    persistPreferredWorkspaceAgentId('gemini')
    const fixture = createAgentApiFixture()
    fixture.api.listAgents = vi.fn(async () => ({
      defaultAgentId: 'bundled-codex',
      agents: [{
        id: 'bundled-codex',
        name: 'Codex',
        description: null,
        source: 'bundled' as const,
        launchHint: null
      }, {
        id: 'gemini',
        name: 'Gemini CLI',
        description: null,
        source: 'detected' as const,
        launchHint: 'gemini --acp'
      }]
    }))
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
      await flushAgentPromises()
    })

    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledWith({
      workspaceRootPath: '/workspace',
      agentId: 'gemini'
    }))
  })

  test('keeps the conversation and draft while reconnecting a disconnected Agent', async () => {
    const fixture = createAgentApiFixture()
    let resolveReconnect!: (descriptor: WorkspaceAgentSessionDescriptor) => void
    fixture.api.reconnect = vi.fn(() =>
      new Promise<WorkspaceAgentSessionDescriptor>((resolve) => {
      resolveReconnect = resolve
      })
    )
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
    act(() => setTextareaValue(textarea, 'Keep this draft'))
    await fixture.emit({
      type: 'message-chunk',
      role: 'agent',
      messageId: 'answer-1',
      text: 'Existing response',
      sessionId: 'agent-1',
      sequence: 1
    })
    await fixture.emit({
      type: 'session-state',
      status: 'error',
      error: 'Agent process exited',
      stopReason: null,
      disconnected: true,
      reconnectable: true,
      sessionId: 'agent-1',
      sequence: 2
    })

    expect(container.textContent).toContain('Agent connection lost')
    expect(container.textContent).toContain('Existing response')
    expect(textarea.value).toBe('Keep this draft')
    expect(textarea.disabled).toBe(false)
    const reconnect = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Reconnect'
    ) as HTMLButtonElement
    expect(reconnect).not.toBeNull()

    act(() => reconnect.click())
    await vi.waitFor(() => expect(fixture.api.reconnect).toHaveBeenCalledWith({
      sessionId: 'agent-1'
    }))
    expect(container.textContent).toContain('Reconnecting to Agent')
    expect(container.textContent).toContain('Existing response')
    expect(textarea.value).toBe('Keep this draft')
    expect(textarea.disabled).toBe(true)

    await act(async () => {
      resolveReconnect({
        id: 'agent-1',
        agentSessionId: 'acp-1',
        agentId: 'bundled-codex',
        title: 'Codex',
        workspaceRootPath: '/workspace',
        cwd: '/workspace',
        agentName: 'Codex',
        protocolVersion: 1,
        status: 'ready',
        disconnected: false,
        reconnectable: false,
        authMethods: [],
        capabilities: {
          listSessions: true,
          loadSession: true,
          resumeSession: true,
          deleteSession: true
        },
        configOptions: [],
        commands: [],
        usage: null,
        restoration: null
      })
      await flushAgentPromises()
    })
    expect(container.textContent).not.toContain('Agent connection lost')
    expect(container.textContent).toContain('Existing response')
    expect(textarea.value).toBe('Keep this draft')
    expect(textarea.disabled).toBe(false)
  })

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
      disconnected: false,
      reconnectable: false,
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

  test('re-sends the exact last failed prompt in the same session', async () => {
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
      await flushAgentPromises()
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      setTextareaValue(textarea, 'Continue this work')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Continue this work'
    }))

    await fixture.emit({
      type: 'session-state',
      status: 'running',
      error: null,
      stopReason: null,
      disconnected: false,
      reconnectable: false,
      sessionId: 'agent-1',
      sequence: 1
    })
    await fixture.emit({
      type: 'session-state',
      status: 'ready',
      error: 'Streaming response failed: [503] The request queue is full.',
      stopReason: null,
      disconnected: false,
      reconnectable: false,
      promptRetryable: true,
      sessionId: 'agent-1',
      sequence: 2
    })

    expect(textarea.disabled).toBe(false)
    expect(container.textContent).toContain('Send again')
    act(() => setTextareaValue(textarea, 'Keep this newer draft'))
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-agent-prompt-retry]'
      )?.click()
      await flushAgentPromises()
    })

    expect(fixture.api.create).toHaveBeenCalledOnce()
    expect(fixture.api.prompt).toHaveBeenNthCalledWith(2, {
      sessionId: 'agent-1',
      prompt: 'Continue this work'
    })
    expect(textarea.value).toBe('Keep this newer draft')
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
          contextRequest={{
            id: 1,
            workspaceRootPath: '/workspace',
            attachment: context
          }}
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
      attachments: [context]
    }))
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()

    await fixture.emit({
      type: 'user-message',
      text: 'Explain and simplify this',
      skill: null,
      attachments: [{
        kind: 'selection',
        filePath: 'chapters/main.typ',
        startLine: 8,
        endLine: 10,
        characterCount: context.source.length
      }],
      sessionId: 'agent-1',
      sequence: 1
    })
    expect(container.querySelector('.workspaceAgentMessageContext')?.textContent)
      .toContain('main.typ · lines 8–10')
  })

  test('turns a selection Skill request into an editable visible draft', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const context = {
      kind: 'selection' as const,
      filePath: 'main.typ',
      startLine: 4,
      endLine: 6,
      source: 'Selected paragraph'
    }

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          isActive
          isVisible
          newConversationRequest={0}
          contextRequest={{
            id: 1,
            workspaceRootPath: '/workspace',
            attachment: context,
            skillId: 'improve-writing'
          }}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe(
      'Improve this selection while preserving its meaning and Typst structure. '
    )
    expect(container.querySelector(
      '[data-agent-selected-skill="improve-writing"]'
    )?.textContent).toContain('Improve writing')
    expect(container.textContent).toContain('Selected content')
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Improve this selection while preserving its meaning and Typst structure.',
      skill: {
        id: 'improve-writing',
        target: 'selection'
      },
      attachments: [context]
    }))
  })

  test('turns a blank-line Skill request into a visible insertion draft', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const context = {
      kind: 'insertion-point' as const,
      filePath: 'main.typ',
      line: 12,
      column: 1,
      sourceBefore: '= Earlier\n',
      sourceAfter: '\n= Later'
    }

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          isActive
          isVisible
          newConversationRequest={0}
          contextRequest={{
            id: 1,
            workspaceRootPath: '/workspace',
            attachment: context,
            skillId: 'continue-writing'
          }}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe(
      'Continue writing at this insertion point, matching the document’s purpose, tone, and Typst structure. '
    )
    expect(container.querySelector(
      '[data-agent-selected-skill="continue-writing"]'
    )?.textContent).toContain('Continue writing')
    expect(container.textContent).toContain('Insertion point')
    expect(container.textContent).toContain('main.typ · line 12')
    expect(container.textContent).toContain('Work with an agent')
    expect(container.textContent).not.toContain('Ready to write here')
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt:
        'Continue writing at this insertion point, matching the document’s purpose, tone, and Typst structure.',
      skill: {
        id: 'continue-writing',
        target: 'insertion'
      },
      attachments: [context]
    }))
  })

  test('attaches a dragged workspace entry, deduplicates it, and sends it visibly', async () => {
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

    const composer = container.querySelector('.workspaceAgentComposer') as HTMLFormElement
    const dragData = createWorkspaceInternalDragData({
      rootPath: '/workspace',
      path: '/workspace/chapters/one.typ',
      relativePath: 'chapters/one.typ',
      name: 'one.typ',
      kind: 'file'
    })
    act(() => {
      dispatchWorkspaceDrop(composer, dragData)
      dispatchWorkspaceDrop(composer, dragData)
    })
    expect(container.querySelectorAll('.workspaceAgentComposerContext')).toHaveLength(1)
    expect(container.textContent).toContain('one.typ')
    expect(container.textContent).toContain('chapters/one.typ')

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      setTextareaValue(textarea, 'Review this file')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Review this file',
      attachments: [{
        kind: 'workspace-entry',
        path: 'chapters/one.typ',
        entryKind: 'file'
      }]
    }))
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()

    await fixture.emit({
      type: 'user-message',
      text: 'Review this file',
      skill: null,
      attachments: [{
        kind: 'workspace-entry',
        path: 'chapters/one.typ',
        entryKind: 'file'
      }],
      sessionId: 'agent-1',
      sequence: 1
    })
    expect(container.querySelector('.workspaceAgentMessageContext')?.textContent)
      .toContain('chapters/one.typ')
  })

  test('keeps a built-in Skill visible and editable before sending it', async () => {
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
          documentContext={createDocumentContext({
            documentState: 'blank',
            entries: [{
              path: 'main.typ',
              name: 'main.typ',
              roles: ['main', 'active']
            }]
          })}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const skillTrigger = container.querySelector<HTMLButtonElement>(
      '[data-agent-skill-trigger]'
    )
    const moreSkills = container.querySelector<HTMLButtonElement>(
      '[data-agent-more-skills]'
    )
    expect(skillTrigger).not.toBeNull()
    expect(moreSkills).not.toBeNull()
    act(() => moreSkills?.click())
    expect(skillTrigger?.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-agent-skill-picker]')).not.toBeNull()
    const slides = container.querySelector<HTMLButtonElement>(
      '[data-agent-skill-id="complex-slides"]'
    )
    expect(slides).not.toBeNull()
    act(() => slides?.click())

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toContain('polished Typst presentation')
    expect(container.querySelector('[data-agent-selected-skill]')?.textContent)
      .toContain('Create complex slides')
    expect(container.textContent).toContain('New document')
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    const skillPrompt = textarea.value
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: skillPrompt.trim(),
      skill: {
        id: 'complex-slides',
        target: 'blank'
      },
      attachments: [{
        kind: 'workspace-entry',
        path: 'main.typ',
        entryKind: 'file'
      }]
    }))
    expect(container.querySelector('[data-agent-selected-skill]')).toBeNull()
  })

  test('keeps document context visible but sends unchanged context only once', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const documentContext = createDocumentContext({
      entries: [{
        path: 'main.typ',
        name: 'main.typ',
        roles: ['main', 'active']
      }]
    })

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          documentContext={documentContext}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    expect(container.querySelector(
      '[data-agent-document-context-entry="main.typ"]'
    )?.textContent).toContain('Main and active file')

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => {
      setTextareaValue(textarea, 'Review this document')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Review this document',
      attachments: [{
        kind: 'workspace-entry',
        path: 'main.typ',
        entryKind: 'file'
      }]
    }))
    expect(container.querySelector(
      '[data-agent-document-context-entry="main.typ"]'
    )).not.toBeNull()

    act(() => {
      setTextareaValue(textarea, 'Continue with the same document')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenNthCalledWith(2, {
      sessionId: 'agent-1',
      prompt: 'Continue with the same document'
    }))

    const remove = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove main.typ from current document context"]'
    )
    act(() => remove?.click())
    expect(container.querySelector(
      '[data-agent-document-context-entry="main.typ"]'
    )).toBeNull()
    act(() => {
      setTextareaValue(textarea, 'Answer without the document')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenNthCalledWith(3, {
      sessionId: 'agent-1',
      prompt: 'Answer without the document'
    }))

    const restore = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Restore'
    ) as HTMLButtonElement
    act(() => restore.click())
    expect(container.querySelector(
      '[data-agent-document-context-entry="main.typ"]'
    )).not.toBeNull()
    act(() => {
      setTextareaValue(textarea, 'Use the document again')
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenNthCalledWith(4, {
      sessionId: 'agent-1',
      prompt: 'Use the document again',
      attachments: [{
        kind: 'workspace-entry',
        path: 'main.typ',
        entryKind: 'file'
      }]
    }))
  })

  test('does not silently replace a session document context when the active file changes', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (activePath: string) => (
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
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => root.render(render('chapters/one.typ')))
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    act(() => root.render(render('chapters/two.typ')))

    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/one.typ"]'
    )).not.toBeNull()
    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/two.typ"]'
    )).toBeNull()
    const update = container.querySelector<HTMLButtonElement>(
      '[data-agent-document-context-update]'
    )
    expect(update).not.toBeNull()

    act(() => update?.click())
    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/one.typ"]'
    )).toBeNull()
    expect(container.querySelector(
      '[data-agent-document-context-entry="chapters/two.typ"]'
    )).not.toBeNull()
  })

  test('uses empty-state examples as editable prompt starters without submitting', async () => {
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
          documentContext={createDocumentContext({
            documentState: 'content',
            entries: [{
              path: 'main.typ',
              name: 'main.typ',
              roles: ['main', 'active']
            }]
          })}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const starter = container.querySelector<HTMLButtonElement>(
      '[data-agent-prompt-starter="summarize-content"]'
    )
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => starter?.click())

    expect(textarea.value).toBe(
      'Summarize the target accurately and keep its important details. '
    )
    expect(document.activeElement).toBe(textarea)
    expect(fixture.api.prompt).not.toHaveBeenCalled()
  })

  test('keeps the current draft when a foreign workspace item is dropped', async () => {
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
    const composer = container.querySelector('.workspaceAgentComposer') as HTMLFormElement
    act(() => {
      setTextareaValue(textarea, 'Keep this draft')
      dispatchWorkspaceDrop(composer, createWorkspaceInternalDragData({
        rootPath: '/other',
        path: '/other/main.typ',
        relativePath: 'main.typ',
        name: 'main.typ',
        kind: 'file'
      }))
    })

    expect(textarea.value).toBe('Keep this draft')
    expect(container.querySelector('.workspaceAgentComposerContext')).toBeNull()
    expect(container.textContent).toContain('different workspace')
  })

  test('attaches workspace entries through the keyboard-accessible picker', async () => {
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
          workspaceAttachmentCandidates={[{
            name: 'main.typ',
            path: 'main.typ',
            entryKind: 'file'
          }, {
            name: 'figures',
            path: 'assets/figures',
            entryKind: 'folder'
          }]}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const attachButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Attach workspace item"]'
    )
    act(() => attachButton?.click())
    const search = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search workspace"]'
    )
    expect(search).not.toBeNull()
    act(() => {
      search?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true
      }))
    })
    act(() => {
      search?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    expect(container.querySelector('.workspaceAgentComposerContext')?.textContent)
      .toContain('assets/figures')

    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set
      valueSetter?.call(search, 'main')
      search?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const result = container.querySelector<HTMLButtonElement>(
      '[data-agent-attachment-candidate="main.typ"]'
    )
    expect(result?.textContent).toContain('main.typ')
    act(() => result?.click())

    expect(container.querySelectorAll('.workspaceAgentComposerContext')).toHaveLength(2)
    expect(container.querySelector(
      '[data-agent-attachment-candidate="main.typ"]'
    )?.getAttribute('aria-selected')).toBe('true')
  })

  test('remeasures the prompt when a hidden Agent panel becomes visible', async () => {
    const fixture = createAgentApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (isVisible: boolean) => (
      <WorkspaceAgentSurface
        api={fixture.api}
        workspaceRootPath="/workspace"
        isActive
        isVisible={isVisible}
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => {
      root.render(render(false))
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    Object.defineProperty(textarea, 'scrollHeight', {
      configurable: true,
      get: () => 38
    })
    textarea.style.height = '144px'

    act(() => root.render(render(true)))

    expect(textarea.style.height).toBe('38px')
  })

})
