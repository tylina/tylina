import { lstat, readdir, readFile } from 'node:fs/promises'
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
  WORKSPACE_AGENT_SKILL_INTENTS,
  WORKSPACE_AGENT_SKILL_RESOURCE_IDS
} from '@tylina/editor-host/workspace-agent-skills'
import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'

const skillsRootPath = fileURLToPath(
  new URL('../../../../../integrations/tylina-skill/skills/', import.meta.url)
)

describe('workspace Agent bundled Skill resources', () => {
  test('resolves development and packaged resource roots explicitly', () => {
    expect(resolveBuiltInSkillsRootPath({
      isPackaged: false,
      appPath: '/repo/apps/desktop',
      resourcesPath: '/Applications/Tylina.app/Contents/Resources'
    })).toBe('/repo/integrations/tylina-skill/skills')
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
      text: expect.stringContaining(
        'Read these exact bundled Skill entrypoints in order with the Tylina skill.read command'
      )
    })
    expect(content[1]).not.toEqual(expect.objectContaining({
      text: expect.stringContaining('/Applications/')
    }))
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

  test('keeps the domain catalog aligned and the external harness entrypoint separate', async () => {
    const catalog = JSON.parse(
      await readFile(new URL('../../../../../integrations/tylina-skill/skills/catalog.json', import.meta.url), 'utf8')
    ) as {
      skills: Array<{
        id: string
        dependencies: string[]
      }>
      entrypoints: Array<{
        id: string
        skill: string
        mode: string
        intent: string
      }>
    }

    const packageIds = (await readdir(skillsRootPath, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
      .sort()
    const catalogIds = catalog.skills.map((skill) => skill.id)

    expect([...catalogIds, 'tylina'].sort()).toEqual(packageIds)
    expect([...WORKSPACE_AGENT_SKILL_RESOURCE_IDS].sort()).toEqual(
      [...catalogIds].sort()
    )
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
      expect(WORKSPACE_AGENT_SKILL_INTENTS, entrypoint.id).toContain(
        entrypoint.intent
      )
      const skill = await readFile(
        `${skillsRootPath}/${entrypoint.skill}/SKILL.md`,
        'utf8'
      )
      expect(skill, `${entrypoint.id} -> ${entrypoint.mode}`).toContain(
        `\`${entrypoint.mode}\``
      )
    }
    const authoring = await readFile(
      `${skillsRootPath}/typst-authoring/SKILL.md`,
      'utf8'
    )
    expect(Buffer.byteLength(authoring), 'always-loaded typst-authoring core')
      .toBeLessThanOrEqual(10 * 1024)
    expect(authoring).toContain('successful validation receipt')
    expect(authoring).toContain('A distinct new artifact beside a populated document')
    expect(authoring).toMatch(
      /Prefer semantic structure/u
    )
    expect(authoring).toMatch(
      /Never infer a scaffold from a filename alone/u
    )
    expect(authoring).toMatch(
      /An explicit user choice identifies which template\s+to apply, but does not prove materialization/u
    )
    expect(authoring).not.toContain('`demo.typ`, `theme.md`')
    expect(authoring).toContain(
      'Creating a file alone does not authorize changing main'
    )
    expect(authoring).toContain('keep one validated entrypoint')
    expect(authoring).toMatch(
      /Report incomplete verification/u
    )
    expect(authoring).toContain('## High-Frequency Typst Boundaries')
    expect(authoring).toContain('table(columns: 2, [Item], [Value])')
    expect(authoring).toContain('## Math Integrity Gate')
    expect(authoring).toContain(
      '#raw("Attention(Q,K,V) = softmax((QKᵀ)/√dₖ)V")'
    )
    expect(authoring).toContain('Use native `$...$` Typst math by default')
    expect(authoring).toContain(
      'Use MiTeX only when the user supplies LaTeX'
    )
    expect(authoring).toContain(
      'Never put LaTeX commands inside native Typst math'
    )
    expect(authoring).toContain('#mitex(`')
    expect(authoring).toContain('#import "@preview/mitex:0.2.7": *')
    expect(authoring).toContain('$ "Attention"(Q, K, V) = op("softmax")((Q K^T) / sqrt(d_k)) V $')
    expect(authoring).toContain('_shared/packages/mitex/README.md')
    expect(authoring).toContain('in-place continuation')
    expect(authoring).toContain('explicit overwrite')
    expect(authoring).toContain('## Package Discovery')
    expect(authoring).not.toContain('_shared/packages/index.json')
    expect(authoring).toMatch(
      /`skillPaths`, `recipePath`, and `demoPath` values/u
    )
    expect(authoring).toContain('add a package merely because it is listed')
    expect(authoring).toContain(
      '`package.list` for the official Typst Universe catalog'
    )
    expect(authoring).toContain('typst-authoring/references/assignment.md')
    expect(authoring).toContain(
      'typst-authoring/references/templates-and-packages.md'
    )
    const assignment = await readFile(
      `${skillsRootPath}/typst-authoring/references/assignment.md`,
      'utf8'
    )
    expect(assignment).toContain('`ezexam` and')
    expect(assignment).toContain('`examora`')
    expect(assignment).toContain('may break a close tie')
    expect(assignment).toContain('explicitly distinct new artifact')
    const templatesAndPackages = await readFile(
      `${skillsRootPath}/typst-authoring/references/templates-and-packages.md`,
      'utf8'
    )
    expect(templatesAndPackages).toMatch(
      /call `template.list` before Web\s+search/u
    )
    expect(templatesAndPackages).toContain('`template.create`')
    expect(templatesAndPackages).toContain('Inspection is read-only')
    expect(templatesAndPackages).toContain('`thumbnail` only for visual comparison')
    expect(templatesAndPackages).toMatch(
      /is a search\s+query, not an exact template spec/u
    )
    expect(templatesAndPackages).toContain('Start with `documentation`')
    expect(templatesAndPackages).not.toContain('@preview/charged-ieee')
    expect(templatesAndPackages).toContain('All packaged text paths are resource identifiers')
    expect(templatesAndPackages).toContain('Call `package.list` before Web search')
    expect(templatesAndPackages).toContain('including packages that are not templates')
    expect(templatesAndPackages).toContain('`skillPaths`')
    const syntaxPatterns = await readFile(
      `${skillsRootPath}/typst-authoring/references/syntax-patterns.md`,
      'utf8'
    )
    expect(syntaxPatterns).toContain('Typst has arrays and dictionaries, not tuples')
    expect(syntaxPatterns).toContain('square brackets always create content')
    expect(syntaxPatterns).toContain('Use `set` to configure element defaults')
    const slides = await readFile(
      `${skillsRootPath}/typst-slides/SKILL.md`,
      'utf8'
    )
    expect(slides).toMatch(
      /read `theme\.md` and `demo\.typ`, keep the demo as the working API\s+example/u
    )
    expect(slides).toContain('`document.setMain`')
    expect(slides).toMatch(/not a filename\s+alone/u)
    expect(slides).toContain('does not prove that its files exist')
    expect(slides).toMatch(/bundled\s+slide-theme convention/u)
    expect(slides).toContain('Use native Typst math by')
    expect(slides).toContain('MiTeX is only for supplied LaTeX')
    expect(slides).toContain('`#raw(...)`')

    const quickMode = await readFile(
      `${skillsRootPath}/typst-slides/references/seaslides/workflows/quick-mode.md`,
      'utf8'
    )
    expect(quickMode).toContain('Use native Typst math by')
    expect(quickMode).toContain('Use MiTeX only for supplied LaTeX')
    expect(quickMode).toContain('`#raw(...)`')

    const sharedStandards = await readFile(
      `${skillsRootPath}/typst-slides/references/seaslides/references/shared-standards.md`,
      'utf8'
    )
    expect(sharedStandards).toContain('#raw("QKᵀ/√dₖ")')
    expect(sharedStandards).toContain('Native Typst Math (default)')
    expect(sharedStandards).toContain('Use MiTeX only when the input actually contains LaTeX')
    expect(sharedStandards).not.toContain('MiTeX Package (default)')
    expect(sharedStandards).not.toContain('NO Unicode math characters')
  })

  test('keeps package discovery routes on existing packaged text resources', async () => {
    const routes = JSON.parse(await readFile(
      `${skillsRootPath}/_shared/packages/skill-map.json`,
      'utf8'
    )) as {
      default_paths: string[]
      category_routes: Record<string, string[]>
      discipline_routes: Record<string, string[]>
      package_routes: Record<string, {
        skill_paths: string[]
        recipe_path?: string
      }>
    }
    const paths = new Set(routes.default_paths)
    for (const group of [routes.category_routes, routes.discipline_routes]) {
      for (const route of Object.values(group)) {
        for (const path of route) paths.add(path)
      }
    }
    for (const route of Object.values(routes.package_routes)) {
      for (const path of route.skill_paths) paths.add(path)
      if (route.recipe_path) paths.add(route.recipe_path)
    }

    expect(paths.size).toBeGreaterThan(0)
    for (const path of paths) {
      expect(isCanonicalVirtualWorkspaceRelativePath(path), path).toBe(true)
      expect((await lstat(`${skillsRootPath}/${path}`)).isFile(), path).toBe(true)
    }
  })

  test('keeps primary workflow resource paths portable and available', async () => {
    const workflowPaths = [
      ...WORKSPACE_AGENT_SKILL_RESOURCE_IDS.map((id) => `${id}/SKILL.md`),
      'typst-authoring/references/assignment.md',
      'typst-authoring/references/templates-and-packages.md',
      'typst-research/references/literature-workflow.md',
      'typst-science/references/scientific-notation.md',
      'typst-linguistics/references/linguistic-notation.md',
      'typst-office/references/office-forms.md',
      'typst-education/references/exams-and-worksheets.md',
      'typst-music/references/music-engraving.md',
      'typst-longform/references/finished-forms.md',
      'typst-slides/references/seaslides/workflows/quick-mode.md',
      'typst-slides/references/seaslides/workflows/select-theme.md',
      'typst-slides/references/seaslides/workflows/visual-review.md',
      'typst-slides/references/seaslides/references/shared-standards.md',
      'typst-slides/references/seaslides/references/shared-standards-extended.md',
      '_shared/docs/typst/language-modes.md',
      '_shared/docs/typst/tables.md',
      '_shared/packages/README.md',
      '_shared/packages/eggs/README.md',
      '_shared/packages/lilaq/README.md',
      '_shared/packages/quill/README.md',
      '_shared/packages/scoryst/README.md',
      '_shared/packages/typed-scores/README.md',
      '_shared/packages/typsium/README.md',
      '_shared/packages/unify/README.md'
    ]
    for (const workflowPath of workflowPaths) {
      const workflow = await readFile(`${skillsRootPath}/${workflowPath}`, 'utf8')
      expect(workflow, workflowPath).not.toContain('${SKILL_DIR}')
      expect(workflow, workflowPath).not.toContain('${TYLINA_SKILLS_ROOT}')

      const resources = [...workflow.matchAll(
        /`((?:_shared|typst-[a-z-]+)\/[^`<>$]+)`/gu
      )].map((match) => match[1])
      for (const resource of resources) {
        await expect(
          lstat(`${skillsRootPath}/${resource}`),
          `${workflowPath} -> ${resource}`
        ).resolves.toBeDefined()
      }
    }
  })

  test('does not package host-specific executable helpers as Skill resources', async () => {
    await expect(lstat(`${skillsRootPath}/typst-slides/scripts`)).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  test('packages revision-pinned scenario guidance and materializable template leaves', async () => {
    expect(JSON.parse(await readFile(
      `${skillsRootPath}/_shared/scenarios/UPSTREAM.json`,
      'utf8'
    ))).toMatchObject({
      repository: 'https://github.com/touying-typ/seaslides',
      revision: '1709e9055f023fda06050c25134b1bb17d04e248',
      source: 'skills/seaslides-typst-slides-skill/templates/scenarios'
    })

    const scenarios = [
      { id: 'cv', skill: 'typst-cv', guideTitle: '# Scenario: CV and Resume' },
      {
        id: 'poster',
        skill: 'typst-poster',
        guideTitle: '# Scenario: Academic and Research Posters'
      },
      {
        id: 'social-cover',
        skill: 'typst-social-cover',
        guideTitle: '# Scenario: Social Covers and Cards'
      }
    ] as const

    for (const scenario of scenarios) {
      const skill = await readFile(`${skillsRootPath}/${scenario.skill}/SKILL.md`, 'utf8')
      expect(skill).toContain(`_shared/scenarios/${scenario.id}/index.json`)
      expect(skill).toContain('`template.create`')
      expect(skill).toContain('not a slide deck')
      const guide = await readFile(
        `${skillsRootPath}/typst-slides/references/seaslides/references/scenarios/${
          scenario.id
        }.md`,
        'utf8'
      )
      expect(guide).toContain(scenario.guideTitle)
      const index = JSON.parse(await readFile(
        `${skillsRootPath}/_shared/scenarios/${scenario.id}/index.json`,
        'utf8'
      )) as { scenario: string; entries: Array<{ entry: string }> }
      expect(index.scenario).toBe(scenario.id)
      expect(index.entries.length).toBeGreaterThan(0)
      for (const entry of index.entries) {
        await expect(lstat(
          `${skillsRootPath}/_shared/scenarios/${scenario.id}/${entry.entry}`
        )).resolves.toBeDefined()
      }
    }
  })

  test('keeps the common package catalog dynamically discoverable', async () => {
    const catalog = JSON.parse(await readFile(
      `${skillsRootPath}/_shared/packages/index.json`,
      'utf8'
    )) as {
      packages: Array<{
        name: string
        readme_path: string
        demo_path: string
        rough_analogues: string[]
      }>
    }

    expect(catalog.packages.length).toBeGreaterThan(10)
    for (const entry of catalog.packages) {
      expect(entry.rough_analogues.length, entry.name).toBeGreaterThan(0)
      await expect(lstat(
        `${skillsRootPath}/_shared/packages/${entry.readme_path}`
      )).resolves.toBeDefined()
      await expect(lstat(
        `${skillsRootPath}/_shared/packages/${entry.demo_path}`
      )).resolves.toBeDefined()
    }
  })
})
