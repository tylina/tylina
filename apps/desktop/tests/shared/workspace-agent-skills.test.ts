import { describe, expect, test } from 'vitest'

import {
  WORKSPACE_AGENT_SKILL_IDS,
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

  test('loads only the selected domain references', () => {
    const slides = createWorkspaceAgentSkillInstruction({
      id: 'touying-slides',
      target: 'blank'
    })
    expect(slides).toContain('tylina_list_templates')
    expect(slides).toContain('@preview/touying:0.7.4')
    expect(slides).toContain('https://typst.app/universe/package/touying/')
    expect(slides).not.toContain('BibLaTeX')
    expect(slides).not.toContain('table.header')

    const paper = createWorkspaceAgentSkillInstruction({
      id: 'write-academic-paper',
      target: 'blank'
    })
    expect(paper).toContain('tylina_list_templates')
    expect(paper).toContain('BibLaTeX')
    expect(paper).toContain('https://typst.app/docs/reference/model/bibliography/')
    expect(paper).not.toContain('@preview/touying')

    const selectedPaper = createWorkspaceAgentSkillInstruction({
      id: 'write-academic-paper',
      target: 'selection'
    })
    expect(selectedPaper).not.toContain('tylina_list_templates')
    expect(selectedPaper).toContain('BibLaTeX')

    const diagnostics = createWorkspaceAgentSkillInstruction({
      id: 'typst-diagnostics',
      target: 'document'
    })
    expect(diagnostics).not.toContain('tylina_list_templates')
    expect(diagnostics).not.toContain('BibLaTeX')
    expect(diagnostics).not.toContain('@preview/touying')
  })

  test('grounds creation Skills in semantic Typst and supplied evidence', () => {
    const authoring = createWorkspaceAgentSkillInstruction({
      id: 'typst-authoring',
      target: 'blank'
    })
    expect(authoring).toContain('markup, code, and math modes')
    expect(authoring).toContain('tylina_list_templates')
    expect(authoring).toContain('https://typst.app/docs/reference/syntax/')

    const proof = createWorkspaceAgentSkillInstruction({
      id: 'write-math-proof',
      target: 'insertion'
    })
    expect(proof).toContain('@preview/theorion:0.6.0')
    expect(proof).toContain('#theorem[Title][Body] <label>')
    expect(proof).toContain('Do not invent a missing argument')

    const table = createWorkspaceAgentSkillInstruction({
      id: 'build-table',
      target: 'selection'
    })
    expect(table).toContain('table.header')
    expect(table).toContain('Do not invent, interpolate, or silently aggregate values')
    expect(table).toContain('https://typst.app/docs/guides/tables/')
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
