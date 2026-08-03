import { describe, expect, test } from 'vitest'

import {
  WORKSPACE_AGENT_SKILL_IDS,
  createWorkspaceAgentSkillInstruction,
  getWorkspaceAgentSkillEntrypoint,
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
      id: 'complex-slides',
      target: 'insertion'
    })).toEqual({
      id: 'complex-slides',
      target: 'insertion'
    })
    expect(normalizeWorkspaceAgentSkillInvocation({
      id: 'touying-slides',
      target: 'document'
    })).toEqual({
      id: 'complex-slides',
      target: 'document'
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
    expect(instruction).toContain('bundled typst-authoring Skill')
    expect(instruction).toContain('Apply mode summarize')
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

  test('resolves each entrypoint to one domain Skill and dependency-first resources', () => {
    const slides = createWorkspaceAgentSkillInstruction({
      id: 'complex-slides',
      target: 'blank'
    })
    expect(slides).toContain('Apply mode complex')
    expect(slides).toContain('typst-slides/SKILL.md')
    expect(slides).toContain('does not prove that the workspace is empty')
    expect(getWorkspaceAgentSkillResourceIds('complex-slides')).toEqual([
      'typst-authoring',
      'typst-slides'
    ])
    expect(getWorkspaceAgentSkillResourceIds('quick-slides')).toEqual([
      'typst-authoring',
      'typst-slides'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-academic-paper')).toEqual([
      'typst-authoring',
      'typst-academic'
    ])
    expect(getWorkspaceAgentSkillResourceIds('typst-diagnostics')).toEqual([
      'typst-authoring'
    ])
    expect(getWorkspaceAgentSkillEntrypoint('quick-slides')).toMatchObject({
      skill: 'typst-slides',
      mode: 'quick'
    })
  })

  test('grounds creation Skills in their selected target', () => {
    const authoring = createWorkspaceAgentSkillInstruction({
      id: 'typst-authoring',
      target: 'blank'
    })
    expect(authoring).toContain('workspace-intent gate')

    const proof = createWorkspaceAgentSkillInstruction({
      id: 'write-math-proof',
      target: 'insertion'
    })
    expect(proof).toContain('source-backed insertion point')

    expect(createWorkspaceAgentSkillInstruction({
      id: 'build-table',
      target: 'selection'
    })).toContain('source-backed selection')
    expect(getWorkspaceAgentSkillResourceIds('build-table')).toEqual([
      'typst-authoring',
      'typst-tables'
    ])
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
