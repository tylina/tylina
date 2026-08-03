// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentWelcome
} from '../../../src/renderer/src/workspace-agent/welcome'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace Agent prompt starters', () => {
  test('offers creation prompts for a blank document', () => {
    const { container, onUsePrompt } = renderWelcome({
      documentState: 'blank'
    })

    expect(container.querySelector(
      '[data-agent-prompt-starter="draft-notes"]'
    )).not.toBeNull()
    expect(container.querySelector(
      '[data-agent-prompt-starter="create-complex-slides"]'
    )).not.toBeNull()
    expect(container.querySelector(
      '[data-agent-prompt-starter="summarize-document"]'
    )).toBeNull()

    act(() => container.querySelector<HTMLButtonElement>(
      '[data-agent-prompt-starter="draft-notes"]'
    )?.click())
    expect(onUsePrompt).toHaveBeenCalledWith(
      'Draft structured notes about: ',
      'organize-notes'
    )
  })

  test('keeps the welcome stable while prioritizing selection prompts', () => {
    const { container, onUsePrompt } = renderWelcome({
      documentState: 'content',
      hasSelection: true
    })

    expect(container.textContent).toContain('Work with an agent')
    expect(container.textContent).not.toContain('Selection attached')
    expect(container.textContent).not.toContain('main.typ')
    expect(container.querySelector(
      '[data-agent-prompt-starter="improve-selection"]'
    )).not.toBeNull()
    expect(container.querySelector(
      '[data-agent-prompt-starter="summarize-document"]'
    )).toBeNull()
    act(() => container.querySelector<HTMLButtonElement>(
      '[data-agent-prompt-starter="improve-selection"]'
    )?.click())
    expect(onUsePrompt).toHaveBeenCalledWith(
      'Improve this selection while preserving its meaning and Typst structure.',
      'improve-writing'
    )
  })

  test('keeps the welcome stable while offering insertion-point prompts', () => {
    const { container } = renderWelcome({
      documentState: 'content',
      hasSelection: false,
      hasInsertion: true
    })

    expect(container.querySelector<HTMLElement>('.workspaceAgentWelcome')?.dataset.context)
      .toBeUndefined()
    expect(container.textContent).toContain('Work with an agent')
    expect(container.textContent).not.toContain('Ready to write here')
    expect(container.textContent).not.toContain('main.typ')
    expect(container.textContent).toContain('Continue from this point')
    expect(container.textContent).toContain('Organize the next ideas')
    expect(container.textContent).toContain('Draft the next section')
    expect(container.querySelector(
      '[data-agent-prompt-starter="continue-writing"]'
    )).not.toBeNull()
    expect(container.querySelector(
      '[data-agent-prompt-starter="summarize-document"]'
    )).toBeNull()
  })
})

function renderWelcome({
  documentState,
  hasSelection = false,
  hasInsertion = false
}: {
  documentState: 'blank' | 'content' | 'unknown'
  hasSelection?: boolean
  hasInsertion?: boolean
}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  const onUsePrompt = vi.fn()
  act(() => root.render(
    <WorkspaceAgentWelcome
      hasSelection={hasSelection}
      hasInsertion={hasInsertion}
      documentState={documentState}
      disabled={false}
      onUsePrompt={onUsePrompt}
    />
  ))
  return { container, onUsePrompt }
}
