import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentSkillInstruction,
  normalizeWorkspaceAgentSkillInvocation
} from '../../src/shared/workspace-agent-skills'

describe('workspace Agent built-in Skills', () => {
  test('accepts only a known Skill and target pair', () => {
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'improve-writing',
      target: 'selection'
    })).toEqual({
      id: 'improve-writing',
      target: 'selection'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'touying-slides',
      target: 'insertion'
    })).toEqual({
      id: 'touying-slides',
      target: 'insertion'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'unknown-skill',
      target: 'document'
    })).toBeNull()
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'typst-diagnostics',
      target: 'workspace'
    })).toBeNull()
  })

  test('creates inspectable guidance for the explicitly selected target', () => {
    const instruction = createWorkspaceAgentSkillInstruction({
      id: 'summarize-content',
      target: 'selection'
    })

    expect(instruction).toContain('explicitly selected')
    expect(instruction).toContain('source-backed selection')
    expect(instruction).toContain('Summarize')
  })

  test('describes an exact insertion point without treating it as a blank document', () => {
    const instruction = createWorkspaceAgentSkillInstruction({
      id: 'continue-writing',
      target: 'insertion'
    })

    expect(instruction).toContain('source-backed insertion point')
    expect(instruction).toContain('Continue writing')
    expect(instruction).not.toContain('current blank document')
  })
})
