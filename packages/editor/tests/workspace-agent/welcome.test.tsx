// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentWelcome
} from '../../src/workspace-agent/welcome'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace Agent prompt starters', () => {
  test('keeps the primary tasks fixed on the Agent home page', () => {
    const { container, onUsePrompt } = renderWelcome()

    expect(starterIds(container)).toEqual([
      'summarize-content',
      'improve-writing',
      'quick-slides',
      'write-cv',
      'create-poster',
      'engrave-music'
    ])
    expect(container.textContent).toContain('Summarize content')
    expect(container.textContent).toContain('Improve writing')
    expect(container.textContent).toContain('Create slides quickly')
    expect(container.textContent).toContain('Write a resume')
    expect(container.textContent).toContain('Create a poster')
    expect(container.textContent).toContain('Engrave music notation')
    expect(container.querySelector('.workspaceAgentWelcome > p')).toBeNull()

    act(() => container.querySelector<HTMLButtonElement>(
      '[data-agent-prompt-starter="improve-writing"]'
    )?.click())
    expect(onUsePrompt).toHaveBeenCalledWith(
      'Improve this selection while preserving its meaning and Typst structure. ',
      'improve-writing'
    )
  })

  test('opens the same Skills picker used by the composer toolbar', () => {
    const { container, onOpenSkills, onUsePrompt } = renderWelcome()

    const moreSkills = container.querySelector<HTMLButtonElement>(
      '[data-agent-more-skills]'
    )
    expect(moreSkills).not.toBeNull()
    expect(moreSkills?.textContent).toContain('More Skills')
    expect(moreSkills?.className).toBe('')

    act(() => moreSkills?.click())
    expect(onOpenSkills).toHaveBeenCalledOnce()
    expect(onUsePrompt).not.toHaveBeenCalled()
  })

  test('disables task and Skills actions together', () => {
    const { container } = renderWelcome(true)

    expect(Array.from(container.querySelectorAll('button')).every(
      (button) => button.disabled
    )).toBe(true)
  })
})

function starterIds(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>(
    '[data-agent-prompt-starter]'
  )).map((element) => element.dataset.agentPromptStarter ?? '')
}

function renderWelcome(disabled = false) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  const onUsePrompt = vi.fn()
  const onOpenSkills = vi.fn()
  act(() => root.render(
    <WorkspaceAgentWelcome
      disabled={disabled}
      onOpenSkills={onOpenSkills}
      onUsePrompt={onUsePrompt}
    />
  ))
  return { container, onOpenSkills, onUsePrompt }
}
