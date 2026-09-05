// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentSurface
} from '../../../../../packages/editor/src/workspace-agent/runtime'
import {
  createAgentApiFixture,
  createDocumentContext,
  flushAgentPromises
} from './runtime-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('workspace Agent composer layout', () => {
  test('keeps context compact and places tools and model controls in one bottom row', async () => {
    const fixture = createAgentApiFixture([{
      id: 'model',
      name: 'Model',
      description: null,
      category: 'model',
      type: 'select',
      currentValue: 'gpt-5.6-sol',
      options: [{
        type: 'option',
        value: 'gpt-5.6-sol',
        name: 'GPT-5.6-Sol',
        description: null
      }]
    }])
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <WorkspaceAgentSurface
          api={fixture.api}
          workspaceRootPath="/workspace"
          documentContext={createDocumentContext({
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
      await flushAgentPromises()
    })

    await vi.waitFor(() => expect(fixture.api.create).toHaveBeenCalledOnce())
    const composer = container.querySelector('.workspaceAgentComposer')
    const contexts = composer?.querySelector('.workspaceAgentComposerContexts')
    const documentContext = contexts?.querySelector(
      '.workspaceAgentDocumentContext'
    )
    const toolbar = composer?.querySelector('.workspaceAgentComposerToolbar')
    const tools = toolbar?.querySelector('.workspaceAgentComposerLeading')
    const controls = toolbar?.querySelector('.workspaceAgentComposerFooter')

    expect(documentContext?.querySelector('header')).toBeNull()
    expect(documentContext?.textContent).toContain('main.typ')
    expect(tools?.querySelector('[data-agent-skill-trigger]')).not.toBeNull()
    expect(tools?.querySelector(
      '[data-agent-attachment-picker-trigger]'
    )).not.toBeNull()
    expect(controls?.querySelector(
      '.workspaceAgentSessionConfigSummary'
    )?.textContent).toContain('GPT-5.6-Sol')
    expect(controls?.querySelector('.workspaceAgentSend')).not.toBeNull()
    expect(composer?.querySelector('textarea')?.nextElementSibling).toBe(toolbar)
  })
})
