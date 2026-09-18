import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createTylinaMcpSkillResourceReader,
  loadTylinaMcpCoreSkillInstructions
} from '../../../src/main/workspace-agent/tylina-mcp-skills'
import { MAX_MCP_SKILL_RESOURCE_BYTES } from '@tylina/agent-tools/skills'

describe('Tylina MCP packaged Skill resources', () => {
  test('loads the Typst core once for MCP session instructions', async () => {
    const skillsRootPath = fileURLToPath(
      new URL('../../../../../integrations/tylina-skill/skills/', import.meta.url)
    )

    const instructions = await loadTylinaMcpCoreSkillInstructions({
      skillsRootPath
    })

    expect(instructions).toContain('# Typst Authoring')
    expect(instructions).toContain('accepts `content`, prefer `[content]`')
    expect(instructions).toContain('## High-Frequency Typst Boundaries')
    expect(instructions).toContain('## Math Integrity Gate')
    expect(instructions).toContain('Use native `$...$` Typst math by default')
    expect(instructions).toContain(
      'Use MiTeX only when the user supplies LaTeX'
    )
    expect(instructions).toContain('## Package Discovery')
    expect(instructions).toContain(
      '`package.list` for the official Typst Universe catalog'
    )
    expect(instructions).not.toContain('_shared/packages/index.json')
    expect(instructions).toMatch(
      /`skillPaths`, `recipePath`, and `demoPath` values/u
    )
    expect(instructions).toContain(
      '$ "Attention"(Q, K, V) = op("softmax")((Q K^T) / sqrt(d_k)) V $'
    )
    expect(instructions).toContain(
      '#raw("Attention(Q,K,V) = softmax((QKᵀ)/√dₖ)V")'
    )
  })

  test('reads shipped progressive indexes and every advertised docs route', async () => {
    const skillsRootPath = fileURLToPath(
      new URL('../../../../../integrations/tylina-skill/skills/', import.meta.url)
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

    const documentationIndex = await readSkillResource({
      path: '_shared/docs/index.json'
    })
    expect(documentationIndex).toMatchObject({
      available: true,
      mediaType: 'application/json'
    })
    if (!documentationIndex.available) throw new Error(documentationIndex.error)
    const documentationCatalog = JSON.parse(documentationIndex.content) as {
      collections: Array<{ id: string; index: string }>
    }
    expect(documentationCatalog).toMatchObject({
      collections: expect.arrayContaining([
        expect.objectContaining({
          id: 'typst',
          index: '_shared/docs/typst/index.json'
        }),
        expect.objectContaining({
          id: 'touying',
          index: '_shared/docs/touying/index.json'
        })
      ])
    })
    for (const collection of documentationCatalog.collections) {
      const collectionIndex = await readSkillResource({ path: collection.index })
      expect(collectionIndex, collection.id).toMatchObject({
        available: true,
        mediaType: 'application/json'
      })
      if (!collectionIndex.available) throw new Error(collectionIndex.error)
      const parsed = JSON.parse(collectionIndex.content) as {
        resourceBase: string
        resources?: Array<{ path: string }>
        routes?: Array<{ path: string }>
      }
      for (const route of [...(parsed.resources ?? []), ...(parsed.routes ?? [])]) {
        await expect(readSkillResource({
          path: `${parsed.resourceBase}/${route.path}`
        }), `${collection.id}:${route.path}`).resolves.toMatchObject({
          available: true
        })
      }
    }

    const packageIndex = await readSkillResource({
      path: '_shared/packages/index.json'
    })
    expect(packageIndex).toMatchObject({
      available: true,
      mediaType: 'application/json'
    })
    if (!packageIndex.available) throw new Error(packageIndex.error)
    const packages = JSON.parse(packageIndex.content) as {
      packages: Array<{
        name: string
        readme_path: string
        demo_path: string
      }>
    }
    expect(packages.packages).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'mitex' }),
      expect.objectContaining({ name: 'theorion' }),
      expect.objectContaining({ name: 'lovelace' })
    ]))
    for (const entry of packages.packages) {
      for (const path of [entry.readme_path, entry.demo_path]) {
        await expect(readSkillResource({
          path: `_shared/packages/${path}`
        }), `${entry.name}:${path}`).resolves.toMatchObject({
          available: true
        })
      }
    }

    await expect(readSkillResource({
      path: '_shared/docs/typst/docs/content/guides/tables.typ'
    })).resolves.toMatchObject({
      available: true,
      mediaType: 'text/x-typst',
      content: expect.stringContaining('title: "Table Guide"')
    })
    await expect(readSkillResource({
      path: '_shared/docs/touying/docs/en/tutorials/dynamic/simple.md'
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
