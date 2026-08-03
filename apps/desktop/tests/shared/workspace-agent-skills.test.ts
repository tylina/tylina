import { describe, expect, test } from 'vitest'

import {
  WORKSPACE_AGENT_SKILL_IDS,
  createWorkspaceAgentSkillInstruction,
  getWorkspaceAgentSkillResourceIds,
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
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'write-academic-paper',
      target: 'blank'
    })).toEqual({
      id: 'write-academic-paper',
      target: 'blank'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'write-assignment',
      target: 'document'
    })).toEqual({
      id: 'write-assignment',
      target: 'document'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'typst-authoring',
      target: 'blank'
    })).toEqual({
      id: 'typst-authoring',
      target: 'blank'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'write-math-proof',
      target: 'insertion'
    })).toEqual({
      id: 'write-math-proof',
      target: 'insertion'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'build-table',
      target: 'selection'
    })).toEqual({
      id: 'build-table',
      target: 'selection'
    })
  })

  test('creates inspectable guidance for the explicitly selected target', () => {
    const instruction = createWorkspaceAgentSkillInstruction({
      id: 'summarize-content',
      target: 'selection'
    })

    expect(instruction).toContain('explicitly selected')
    expect(instruction).toContain('source-backed selection')
    expect(instruction).toContain('bundled Skill package')
  })

  test('describes an exact insertion point without treating it as a blank document', () => {
    const instruction = createWorkspaceAgentSkillInstruction({
      id: 'continue-writing',
      target: 'insertion'
    })

    expect(instruction).toContain('source-backed insertion point')
    expect(instruction).not.toContain('current blank document')
  })

  test('accepts the creation and review task ids without embedding their bodies', () => {
    const paper = normalizeWorkspaceAgentSkillInvocation({
      id: 'write-academic-paper',
      target: 'document'
    })
    const assignment = normalizeWorkspaceAgentSkillInvocation({
      id: 'write-assignment',
      target: 'document'
    })
    expect(paper).not.toBeNull()
    expect(assignment).not.toBeNull()
    expect(createWorkspaceAgentSkillInstruction(paper!)).not.toContain(
      'Never invent citations'
    )
    expect(createWorkspaceAgentSkillInstruction(assignment!)).not.toContain(
      'assignment prompt from the answer'
    )
  })

  test('loads the selected bundled Skill package before shared dependencies', () => {
    const slides = createWorkspaceAgentSkillInstruction({
      id: 'touying-slides',
      target: 'blank'
    })
    expect(slides).toContain('tylina_list_templates')
    expect(getWorkspaceAgentSkillResourceIds('touying-slides')).toEqual([
      'touying-slides',
      'typst-authoring',
      'typst-slides-complex'
    ])
    expect(getWorkspaceAgentSkillResourceIds('quick-slides')).toEqual([
      'quick-slides',
      'typst-authoring',
      'typst-slides-simple'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-academic-paper')).toEqual([
      'write-academic-paper',
      'typst-authoring',
      'typst-academic'
    ])
    expect(getWorkspaceAgentSkillResourceIds('typst-diagnostics')).toEqual([
      'typst-diagnostics',
      'typst-authoring'
    ])
  })

  test('grounds creation Skills in their selected target', () => {
    const authoring = createWorkspaceAgentSkillInstruction({
      id: 'typst-authoring',
      target: 'blank'
    })
    expect(authoring).toContain('tylina_list_templates')

    const proof = createWorkspaceAgentSkillInstruction({
      id: 'write-math-proof',
      target: 'insertion'
    })
    expect(proof).toContain('source-backed insertion point')

    expect(createWorkspaceAgentSkillInstruction({
      id: 'build-table',
      target: 'selection'
    })).toContain('source-backed selection')
    expect(getWorkspaceAgentSkillResourceIds('build-table')[0]).toBe('build-table')
    expect(getWorkspaceAgentSkillResourceIds('build-table')).toContain('typst-tables')
  })

  test('keeps every target-specific instruction bounded', () => {
    const targets = ['selection', 'insertion', 'document', 'blank'] as const
    for (const id of WORKSPACE_AGENT_SKILL_IDS) {
      for (const target of targets) {
        const instruction = createWorkspaceAgentSkillInstruction({ id, target })
        expect(instruction.length, `${id}/${target}`).toBeLessThanOrEqual(8_192)
      }
    }
  })
})
