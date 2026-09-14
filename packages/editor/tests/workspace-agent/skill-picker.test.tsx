// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentSkillPicker
} from '../../src/workspace-agent/skill-picker'
import {
  filterWorkspaceAgentSkills
} from '../../src/workspace-agent/skill-catalog'
import { translate } from '@tylina/editor-host/locale'
import {
  getWorkspaceAgentSkillEntrypoint
} from '@tylina/editor-host/workspace-agent-skills'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace Agent Skill picker', () => {
  test('ranks Skills for the visible document target and filters translated text', () => {
    expect(filterWorkspaceAgentSkills({
      query: '',
      target: 'blank',
      translate: (key) => translate('en', key)
    }).slice(0, 3).map((skill) => skill.id)).toEqual([
      'write-report',
      'quick-slides',
      'typst-authoring'
    ])

    const blankSkills = filterWorkspaceAgentSkills({
      query: '',
      target: 'blank',
      translate: (key) => translate('en', key)
    })
    const firstNonCreation = blankSkills.findIndex((skill) =>
      getWorkspaceAgentSkillEntrypoint(skill.id).intent !== 'create-or-edit'
    )
    expect(firstNonCreation).toBeGreaterThan(0)
    expect(blankSkills.slice(firstNonCreation).every((skill) =>
      getWorkspaceAgentSkillEntrypoint(skill.id).intent !== 'create-or-edit'
    )).toBe(true)

    expect(filterWorkspaceAgentSkills({
      query: 'proof',
      target: 'selection',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual([
      'write-math-proof',
      'review-math-proof',
      'write-theorem'
    ])

    expect(filterWorkspaceAgentSkills({
      query: 'table',
      target: 'selection',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual([
      'build-table',
      'clarify-table'
    ])

    expect(filterWorkspaceAgentSkills({
      query: 'assignment',
      target: 'blank',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual(['write-assignment'])

    expect(filterWorkspaceAgentSkills({
      query: 'music notation',
      target: 'document',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual([
      'review-music',
      'engrave-music'
    ])

    expect(filterWorkspaceAgentSkills({
      query: 'create notes',
      target: 'blank',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual(['write-notes'])

    expect(filterWorkspaceAgentSkills({
      query: 'diagram',
      target: 'insertion',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual(['build-diagram'])

    expect(filterWorkspaceAgentSkills({
      query: 'resume',
      target: 'blank',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual(['write-cv'])

    expect(filterWorkspaceAgentSkills({
      query: 'social cover',
      target: 'blank',
      translate: (key) => translate('en', key)
    }).map((skill) => skill.id)).toEqual(['create-social-cover'])
  })

  test('selects one Skill by keyboard without starting a task', () => {
    const onSelect = vi.fn()
    const onRequestClose = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(
      <WorkspaceAgentSkillPicker
        target="selection"
        selectedSkillId={null}
        onSelect={onSelect}
        onRequestClose={onRequestClose}
      />
    ))

    const search = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search built-in Skills"]'
    )
    expect(document.activeElement).toBe(search)
    act(() => {
      search?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true
      }))
      search?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true
      }))
    })

    expect(onSelect).toHaveBeenCalledWith('summarize-content')
    expect(onRequestClose).not.toHaveBeenCalled()
  })
})
