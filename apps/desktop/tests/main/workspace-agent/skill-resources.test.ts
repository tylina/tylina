import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  resolveBuiltInSkillsRootPath
} from '../../../src/main/workspace-agent/skill-resources'
import {
  createWorkspaceAgentPromptContent
} from '../../../src/main/workspace-agent/prompt-content'
import {
  WORKSPACE_AGENT_SKILL_IDS,
  WORKSPACE_AGENT_SKILL_RESOURCE_IDS
} from '../../../src/shared/workspace-agent-skills'

const skillsRootPath = fileURLToPath(
  new URL('../../../resources/skills', import.meta.url)
)

describe('workspace Agent bundled Skill resources', () => {
  test('resolves development and packaged resource roots explicitly', () => {
    expect(resolveBuiltInSkillsRootPath({
      isPackaged: false,
      appPath: '/repo/apps/desktop',
      resourcesPath: '/Applications/Tylina.app/Contents/Resources'
    })).toBe('/repo/apps/desktop/resources/skills')
    expect(resolveBuiltInSkillsRootPath({
      isPackaged: true,
      appPath: '/Applications/Tylina.app/Contents/Resources/app.asar',
      resourcesPath: '/Applications/Tylina.app/Contents/Resources'
    })).toBe('/Applications/Tylina.app/Contents/Resources/skills')
  })

  test('routes a selected Skill without copying packaged bodies into the user message', async () => {
    const content = await createWorkspaceAgentPromptContent({
      cwd: '/workspace',
      prompt: 'Make a short deck about source mapping.',
      skill: { id: 'quick-slides', target: 'blank' },
      attachments: []
    })

    expect(content).toHaveLength(2)
    expect(content[0]).toEqual({
      type: 'text',
      text: 'Make a short deck about source mapping.'
    })
    expect(content[1]).toMatchObject({
      type: 'text',
      annotations: { audience: ['assistant'] },
      text: expect.stringContaining('typst-slides/SKILL.md')
    })
    expect(content.map((block) => block.type === 'text' ? block.text : '')
      .join('\n')).not.toContain('# Typst Authoring')
  })

  test('sends only editable user text when no task Skill is selected', async () => {
    const content = await createWorkspaceAgentPromptContent({
      cwd: '/workspace',
      prompt: 'Add a reader-visible title to the current component.',
      skill: null,
      attachments: []
    })

    expect(content).toEqual([{
      type: 'text',
      text: 'Add a reader-visible title to the current component.'
    }])
  })

  test('keeps every checked-in Skill package aligned with the resource catalog', async () => {
    const catalog = JSON.parse(
      await readFile(`${skillsRootPath}/catalog.json`, 'utf8')
    ) as {
      skills: Array<{
        id: string
        dependencies: string[]
      }>
      entrypoints: Array<{
        id: string
        skill: string
        mode: string
      }>
    }

    const packageIds = (await readdir(skillsRootPath, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
      .sort()
    const catalogIds = catalog.skills.map((skill) => skill.id)

    expect([...catalogIds].sort()).toEqual(packageIds)
    expect([...WORKSPACE_AGENT_SKILL_RESOURCE_IDS].sort()).toEqual(packageIds)
    expect(catalog.entrypoints.map((entrypoint) => entrypoint.id).sort()).toEqual(
      [...WORKSPACE_AGENT_SKILL_IDS].sort()
    )
    for (const id of WORKSPACE_AGENT_SKILL_RESOURCE_IDS) {
      const skill = await readFile(`${skillsRootPath}/${id}/SKILL.md`, 'utf8')
      expect(skill).toMatch(new RegExp(`^---\\nname: ${id}\\n`, 'u'))
      expect(skill.length, id).toBeLessThanOrEqual(64 * 1024)
      expect(await readFile(
        `${skillsRootPath}/${id}/agents/openai.yaml`,
        'utf8'
      )).toContain('interface:')
    }
    for (const skill of catalog.skills) {
      expect(new Set(skill.dependencies).size, skill.id).toBe(
        skill.dependencies.length
      )
      for (const dependency of skill.dependencies) {
        expect(catalogIds, `${skill.id} -> ${dependency}`).toContain(dependency)
      }
    }
    for (const entrypoint of catalog.entrypoints) {
      expect(catalogIds, entrypoint.id).toContain(entrypoint.skill)
      expect(entrypoint.mode.trim(), entrypoint.id).not.toBe('')
    }
    const authoring = await readFile(
      `${skillsRootPath}/typst-authoring/SKILL.md`,
      'utf8'
    )
    expect(authoring).toContain('call `tylina_list_templates` before Web search')
    expect(authoring).toContain('successful validation receipt')
  })

  test('packages a clean, revision-pinned SeaSlides helper snapshot', async () => {
    const scriptRootPath = `${skillsRootPath}/typst-slides/scripts`
    const entries = await readdir(scriptRootPath, { recursive: true })
    expect(entries.some((entry) =>
      entry.split('/').includes('__pycache__') || entry.endsWith('.pyc')
    )).toBe(false)
    expect(JSON.parse(await readFile(`${scriptRootPath}/UPSTREAM.json`, 'utf8')))
      .toMatchObject({
        repository: 'https://github.com/touying-typ/seaslides',
        revision: '56bc9fb36b8af42af04211aa994f2fbbc34b6df9'
      })
    expect(await readFile(`${scriptRootPath}/TYLINA.md`, 'utf8'))
      .toContain('Never run `project_manager.py init` in Tylina.')
  })
})
