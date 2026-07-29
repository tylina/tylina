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

  test('composes source, diagnostic, and visual verification workflows', () => {
    const sourceInstruction = createWorkspaceAgentSkillInstruction({
      id: 'continue-writing',
      target: 'insertion'
    })
    const diagnosticInstruction = createWorkspaceAgentSkillInstruction({
      id: 'typst-diagnostics',
      target: 'document'
    })
    const visualInstruction = createWorkspaceAgentSkillInstruction({
      id: 'touying-slides',
      target: 'blank'
    })

    expect(sourceInstruction).toContain('tylina_validate_document')
    expect(sourceInstruction).not.toContain('tylina_render_overview')
    expect(diagnosticInstruction).toContain('structured diagnostics')
    expect(diagnosticInstruction).toContain('tylina_validate_document')
    expect(visualInstruction).toContain('tylina_render_overview')
    expect(visualInstruction).toContain('tylina_render_page')
    expect(visualInstruction).toContain('existing Touying import')
    expect(visualInstruction).not.toMatch(/touying:\\d/u)
  })

  test('keeps package, evidence, table, and assignment work grounded', () => {
    const tableInstruction = createWorkspaceAgentSkillInstruction({
      id: 'clarify-table',
      target: 'selection'
    })
    expect(tableInstruction).toContain('Do not invent missing values')
    expect(tableInstruction).toContain('semantic table')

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
    expect(createWorkspaceAgentSkillInstruction(paper!)).toContain(
      'Never invent citations, evidence, or results'
    )
    expect(createWorkspaceAgentSkillInstruction(assignment!)).toContain(
      'distinguish the assignment prompt from the answer'
    )
  })
})
