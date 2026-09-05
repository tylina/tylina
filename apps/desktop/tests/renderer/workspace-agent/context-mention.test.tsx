// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  findWorkspaceAgentContextMention
} from '../../../../../packages/editor/src/workspace-agent/context-mention'
import {
  WorkspaceAgentSurface
} from '../../../../../packages/editor/src/workspace-agent/runtime'
import {
  createAgentApiFixture,
  flushAgentPromises
} from './runtime-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('workspace Agent context mentions', () => {
  test('recognizes a context query only at a prompt token boundary', () => {
    expect(findWorkspaceAgentContextMention('@chap', 5)).toEqual({
      start: 0,
      end: 5,
      query: 'chap'
    })
    expect(findWorkspaceAgentContextMention('Review @figures/ch', 18)).toEqual({
      start: 7,
      end: 18,
      query: 'figures/ch'
    })
    expect(findWorkspaceAgentContextMention('mail@example.com', 16)).toBeNull()
    expect(findWorkspaceAgentContextMention('Use @one then', 13)).toBeNull()
  })

  test('turns an @ query into a visible attachment without sending', async () => {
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
            name: 'chart.svg',
            path: 'assets/chart.svg',
            entryKind: 'file'
          }, {
            name: 'chapters',
            path: 'chapters',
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

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => typePrompt(textarea, 'Review @cha'))

    const picker = container.querySelector('[data-agent-context-mention]')
    expect(picker).not.toBeNull()
    expect(textarea.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelectorAll('[data-agent-context-candidate]'))
      .toHaveLength(2)
    expect(picker?.textContent).toContain('chart.svg')
    expect(picker?.textContent).toContain('chapters')
    expect(picker?.textContent).not.toContain('main.typ')

    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })

    expect(textarea.value).toBe('Review ')
    expect(container.querySelector('[data-agent-context-mention]')).toBeNull()
    expect(container.querySelector('.workspaceAgentComposerContext')?.textContent)
      .toContain('assets/chart.svg')
    expect(fixture.api.prompt).not.toHaveBeenCalled()

    act(() => typePrompt(textarea, 'Review this'))
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })
    await vi.waitFor(() => expect(fixture.api.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      prompt: 'Review this',
      attachments: [{
        kind: 'workspace-entry',
        path: 'assets/chart.svg',
        entryKind: 'file'
      }]
    }))
  })

  test('keeps ordinary @ text and dismisses the active query with Escape', async () => {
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
          }]}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => typePrompt(textarea, 'mail@example.com'))
    expect(container.querySelector('[data-agent-context-mention]')).toBeNull()

    act(() => typePrompt(textarea, 'Ask @main'))
    expect(container.querySelector('[data-agent-context-mention]')).not.toBeNull()
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true
      }))
    })
    expect(container.querySelector('[data-agent-context-mention]')).toBeNull()
    expect(textarea.value).toBe('Ask @main')
    expect(fixture.api.prompt).not.toHaveBeenCalled()
  })

  test('offers current-workspace mentions after switching workspaces', async () => {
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
    await act(async () => {
      root.render(render('/other-workspace'))
      await flushAgentPromises()
    })
    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledTimes(2))

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    act(() => typePrompt(textarea, '@main'))
    expect(container.querySelector('[data-agent-context-mention]')).not.toBeNull()
    expect(textarea.value).toBe('@main')
    expect(fixture.api.prompt).not.toHaveBeenCalled()
  })
})

function typePrompt(textarea: HTMLTextAreaElement, value: string): void {
  const valueSetter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value'
  )?.set
  valueSetter?.call(textarea, value)
  textarea.setSelectionRange(value.length, value.length)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}
