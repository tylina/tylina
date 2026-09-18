import { describe, expect, test } from 'vitest'

import {
  WORKSPACE_AGENT_SKILL_IDS,
  createWorkspaceAgentSkillInstruction,
  getWorkspaceAgentSkillEntrypoint,
  getWorkspaceAgentSkillResourceIds,
  normalizeWorkspaceAgentSkillInvocation
} from '@tylina/editor-host/workspace-agent-skills'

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
      id: 'write-thesis',
      target: 'blank'
    })).toEqual({
      id: 'write-thesis',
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
    expect(instruction).toContain('does not modify workspace files')
  })

  test('describes an exact insertion point without treating it as a blank document', () => {
    const instruction = createWorkspaceAgentSkillInstruction({
      id: 'continue-writing',
      target: 'insertion'
    })

    expect(instruction).toContain('source-backed insertion point')
    expect(instruction).toContain('requires existing target content')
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
    expect(slides).toContain('The selected Skill entrypoints are already loaded in this prompt')
    expect(slides).toContain('Do not substitute a similarly named host or global Skill')
    expect(slides).toContain('does not prove that the workspace is empty')
    expect(getWorkspaceAgentSkillResourceIds('complex-slides')).toEqual([
      'typst-authoring',
      'typst-slides'
    ])
    expect(getWorkspaceAgentSkillResourceIds('quick-slides')).toEqual([
      'typst-authoring',
      'typst-slides'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-cv')).toEqual([
      'typst-authoring',
      'typst-cv'
    ])
    expect(getWorkspaceAgentSkillResourceIds('create-poster')).toEqual([
      'typst-authoring',
      'typst-poster'
    ])
    expect(getWorkspaceAgentSkillResourceIds('create-social-cover')).toEqual([
      'typst-authoring',
      'typst-social-cover'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-academic-paper')).toEqual([
      'typst-authoring',
      'typst-academic'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-thesis')).toEqual([
      'typst-authoring',
      'typst-longform',
      'typst-academic',
      'typst-thesis'
    ])
    const thesis = createWorkspaceAgentSkillInstruction({
      id: 'write-thesis',
      target: 'blank'
    })
    expect(thesis).toContain(
      'typst-longform/SKILL.md, typst-academic/SKILL.md, typst-thesis/SKILL.md'
    )
    expect(getWorkspaceAgentSkillResourceIds('research-literature')).toEqual([
      'typst-authoring',
      'typst-academic',
      'typst-research'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-scientific-document')).toEqual([
      'typst-authoring',
      'typst-science'
    ])
    expect(getWorkspaceAgentSkillResourceIds('review-linguistics')).toEqual([
      'typst-authoring',
      'typst-linguistics'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-office-document')).toEqual([
      'typst-authoring',
      'typst-office'
    ])
    expect(getWorkspaceAgentSkillResourceIds('create-exam')).toEqual([
      'typst-authoring',
      'typst-education'
    ])
    expect(getWorkspaceAgentSkillResourceIds('engrave-music')).toEqual([
      'typst-authoring',
      'typst-music'
    ])
    expect(getWorkspaceAgentSkillResourceIds('review-music')).toEqual([
      'typst-authoring',
      'typst-music'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-notes')).toEqual([
      'typst-authoring',
      'typst-longform'
    ])
    expect(getWorkspaceAgentSkillResourceIds('write-book')).toEqual([
      'typst-authoring',
      'typst-longform'
    ])
    expect(getWorkspaceAgentSkillResourceIds('typst-diagnostics')).toEqual([
      'typst-authoring'
    ])
    expect(getWorkspaceAgentSkillEntrypoint('quick-slides')).toMatchObject({
      skill: 'typst-slides',
      mode: 'quick'
    })
    expect(getWorkspaceAgentSkillEntrypoint('organize-notes')).toMatchObject({
      skill: 'typst-authoring',
      mode: 'organize-notes',
      intent: 'transform-existing'
    })
    expect(getWorkspaceAgentSkillEntrypoint('write-cv')).toMatchObject({
      skill: 'typst-cv',
      mode: 'write',
      intent: 'create-or-edit'
    })
    expect(getWorkspaceAgentSkillEntrypoint('write-thesis')).toMatchObject({
      skill: 'typst-thesis',
      mode: 'write',
      intent: 'create-or-edit'
    })
    expect(getWorkspaceAgentSkillEntrypoint('review-exam')).toMatchObject({
      skill: 'typst-education',
      mode: 'review',
      intent: 'review'
    })
    expect(getWorkspaceAgentSkillEntrypoint('review-scientific-notation')).toMatchObject({
      skill: 'typst-science',
      mode: 'review',
      intent: 'review'
    })
  })

  test('grounds creation Skills in their selected target', () => {
    const authoring = createWorkspaceAgentSkillInstruction({
      id: 'typst-authoring',
      target: 'blank'
    })
    expect(authoring).toContain('Reuse an existing scaffold')
    expect(authoring).toContain('replacing a populated document requires')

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

    expect(createWorkspaceAgentSkillInstruction({
      id: 'typst-diagnostics',
      target: 'document'
    })).toContain('applies the smallest safe fix')
  })

  test('keeps creation at the selected document target and uses the current command protocol', () => {
    const instruction = createWorkspaceAgentSkillInstruction({ id: 'build-diagram', target: 'document' })
    expect(instruction).toContain('Continue in the current document')
    expect(instruction).toContain('A populated document is not a reason to create a separate artifact')
    expect(instruction).toContain('call skill.read only for an exact reference')
    expect(instruction).not.toContain('tylina_read_skill_resource')
    expect(instruction).not.toContain('tylina_set_main_file')
    expect(instruction).not.toContain('prefer a new file')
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
