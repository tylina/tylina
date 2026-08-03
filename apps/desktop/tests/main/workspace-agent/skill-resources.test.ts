import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentSkillResourceLoader,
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

  test('loads only the core and domain resources selected by the visible Skill', async () => {
    const loadSkillResources = createWorkspaceAgentSkillResourceLoader({ skillsRootPath })

    const quickSlides = await loadSkillResources('quick-slides')
    expect(quickSlides).toHaveLength(2)
    expect(quickSlides[0]).toContain('Tylina bundled Skill resource: typst-authoring')
    expect(quickSlides[1]).toContain('Tylina bundled Skill resource: typst-slides')
    expect(quickSlides[1]).toContain("read only that theme's `theme.md` and")
    expect(quickSlides[1]).toContain('Mode Decision Gate')
    expect(quickSlides[1]).toContain('tylina_read_skill_resource')
    expect(quickSlides[1]).toContain(
      '${TYLINA_SKILLS_ROOT}/_shared/slides/themes'
    )
    expect(quickSlides[1]).toContain(
      '`${SKILL_DIR}/...` maps to `typst-slides/...'
    )
    expect(quickSlides[1]).toContain(
      '`${TYLINA_SKILLS_ROOT}/...` maps to the path after that prefix'
    )
    expect(quickSlides[1]).not.toContain(
      `${skillsRootPath}/_shared/slides/themes`
    )

    const complexSlides = await loadSkillResources('complex-slides')
    expect(complexSlides).toHaveLength(2)
    expect(complexSlides[1]).toContain('complete SeaSlides-derived presentation process')
    expect(complexSlides[1]).toContain('/references/seaslides')

    const chart = await loadSkillResources('build-chart')
    expect(chart).toHaveLength(2)
    expect(chart[0]).toContain('Tylina bundled Skill resource: typst-authoring')
    expect(chart[1]).toContain('Tylina bundled Skill resource: typst-charts')
    expect(chart.join('\n')).not.toContain('Tylina bundled Skill resource: typst-slides')
  })

  test('injects trusted resource guidance before the editable user prompt', async () => {
    const content = await createWorkspaceAgentPromptContent({
      cwd: '/workspace',
      prompt: 'Make a short deck about source mapping.',
      skill: { id: 'quick-slides', target: 'blank' },
      attachments: [],
      loadSkillResources: createWorkspaceAgentSkillResourceLoader({ skillsRootPath })
    })

    expect(content).toHaveLength(4)
    expect(content[0]).toMatchObject({ type: 'text' })
    expect(content[1]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('Tylina bundled Skill resource: typst-authoring')
    })
    expect(content[2]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('Tylina bundled Skill resource: typst-slides')
    })
    expect(content[3]).toEqual({
      type: 'text',
      text: 'Make a short deck about source mapping.'
    })
  })

  test('always injects the shared Typst authoring contract without a selected Skill', async () => {
    const content = await createWorkspaceAgentPromptContent({
      cwd: '/workspace',
      prompt: 'Add a reader-visible title to the current component.',
      skill: null,
      attachments: [],
      loadSkillResources: createWorkspaceAgentSkillResourceLoader({ skillsRootPath })
    })

    expect(content).toHaveLength(2)
    expect(content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('Treat `content` and `str` as different APIs.')
    })
    expect(content[0]?.type === 'text' ? content[0].text : '')
      .toContain('content, use `[content]`')
    expect(content[1]).toEqual({
      type: 'text',
      text: 'Add a reader-visible title to the current component.'
    })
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
  })
})
