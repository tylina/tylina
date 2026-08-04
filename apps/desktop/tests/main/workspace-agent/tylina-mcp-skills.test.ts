import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createTylinaMcpSkillResourceReader,
  loadTylinaMcpCoreSkillInstructions,
  MAX_MCP_SKILL_RESOURCE_BYTES
} from '../../../src/main/workspace-agent/tylina-mcp-skills'

describe('Tylina MCP packaged Skill resources', () => {
  test('loads the Typst core once for MCP session instructions', async () => {
    const skillsRootPath = fileURLToPath(
      new URL('../../../resources/skills', import.meta.url)
    )

    const instructions = await loadTylinaMcpCoreSkillInstructions({
      skillsRootPath
    })

    expect(instructions).toContain('# Typst Authoring')
    expect(instructions).toContain('content, use `[content]`')
  })

  test('reads the shipped progressive Slides indexes and references', async () => {
    const skillsRootPath = fileURLToPath(
      new URL('../../../resources/skills', import.meta.url)
    )
    const readSkillResource = createTylinaMcpSkillResourceReader({ skillsRootPath })

    const tierIndex = await readSkillResource({
      path: '_shared/slides/themes/custom-rich/index.json'
    })
    expect(tierIndex).toMatchObject({
      available: true,
      mediaType: 'application/json'
    })
    if (!tierIndex.available) throw new Error(tierIndex.error)
    expect(JSON.parse(tierIndex.content)).toMatchObject({
      themes: expect.arrayContaining([
        expect.objectContaining({ name: 'aurora-prism' })
      ])
    })

    await expect(readSkillResource({
      path: [
        'typst-slides',
        'references',
        'seaslides',
        'references',
        'template-designer.md'
      ].join('/')
    })).resolves.toMatchObject({
      available: true,
      mediaType: 'text/markdown',
      content: expect.stringContaining('Template Designer')
    })

    await expect(readSkillResource({
      path: '_shared/typst/docs/content/guides/tables.typ'
    })).resolves.toMatchObject({
      available: true,
      mediaType: 'text/x-typst',
      content: expect.stringContaining('title: "Table Guide"')
    })
    await expect(readSkillResource({
      path: '_shared/touying/docs/en/tutorials/dynamic/simple.md'
    })).resolves.toMatchObject({
      available: true,
      mediaType: 'text/markdown',
      content: expect.stringContaining('#pause')
    })
  })

  test('reads one bounded text resource through its portable resource path', async () => {
    const skillsRootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-skills-'))
    const resourcePath = '_shared/slides/themes/custom-rich/index.json'
    const contents = '{"version":"4.0","themes":[]}\n'
    await writeResource(skillsRootPath, resourcePath, contents)
    const readSkillResource = createTylinaMcpSkillResourceReader({ skillsRootPath })

    await expect(readSkillResource({ path: resourcePath })).resolves.toMatchObject({
      available: true,
      path: resourcePath,
      mediaType: 'application/json',
      bytes: Buffer.byteLength(contents),
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
      content: contents
    })
  })

  test('rejects paths and files outside the trusted text-resource boundary', async () => {
    const parentPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-skills-boundary-'))
    const skillsRootPath = join(parentPath, 'skills')
    const outsidePath = join(parentPath, 'outside.md')
    await mkdir(skillsRootPath)
    await writeFile(outsidePath, '# Outside\n', 'utf8')
    await symlink(outsidePath, join(skillsRootPath, 'linked.md'))
    await writeResource(skillsRootPath, 'image.png', 'not a supported text resource')
    await writeResource(
      skillsRootPath,
      'oversized.md',
      'x'.repeat(MAX_MCP_SKILL_RESOURCE_BYTES + 1)
    )
    const readSkillResource = createTylinaMcpSkillResourceReader({ skillsRootPath })

    for (const path of [
      '../outside.md',
      '/outside.md',
      'nested\\outside.md',
      'linked.md',
      'image.png',
      'oversized.md',
      'missing.md'
    ]) {
      await expect(readSkillResource({ path })).resolves.toMatchObject({
        available: false,
        path,
        error: expect.any(String)
      })
    }
  })
})

async function writeResource(
  skillsRootPath: string,
  resourcePath: string,
  contents: string
): Promise<void> {
  const path = join(skillsRootPath, ...resourcePath.split('/'))
  const { dirname } = await import('node:path')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, contents, 'utf8')
}
