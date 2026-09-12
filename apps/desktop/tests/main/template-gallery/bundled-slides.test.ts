import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  BUNDLED_SLIDE_THEME_TIERS,
  createBundledSlideThemeInitializer,
  loadBundledSlideThemeCatalog
} from '@tylina/templates/node/bundled-slides'
import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

describe('bundled slide themes', () => {
  test('ships a rendered preview for every complete built-in theme', async () => {
    const desktopRootPath = resolve(process.cwd())
    const resourceRootPath = join(
      desktopRootPath,
      '..',
      '..',
      'integrations',
      'tylina-skill',
      'resources'
    )
    const previewRootPath = join(
      resourceRootPath,
      'template-previews',
      'slides'
    )
    const publicRootUrl = pathToFileURL(`${resourceRootPath}${sep}`)
    const catalog = await loadBundledSlideThemeCatalog({
      skillsRootPath: join(
        desktopRootPath,
        '..',
        '..',
        'integrations',
        'tylina-skill',
        'skills'
      ),
      previewRootPath
    })

    expect(catalog).toHaveLength(134)
    expect(catalog.every((template) => template.thumbnailUrl !== null)).toBe(true)
    await Promise.all(catalog.map(async (template) => {
      if (!template.thumbnailUrl) throw new Error(`Missing preview for ${template.spec}`)
      const previewPath = fileURLToPath(new URL(template.thumbnailUrl, publicRootUrl))
      const previewRelativePath = relative(previewRootPath, previewPath)
      expect(isAbsolute(previewRelativePath)).toBe(false)
      expect(previewRelativePath.startsWith(`..${sep}`)).toBe(false)
      const preview = await readFile(previewPath)

      expect(preview.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      )
      expect(preview.subarray(12, 16).toString('ascii')).toBe('IHDR')
      expect(preview.readUInt32BE(16)).toBeGreaterThan(0)
      expect(preview.readUInt32BE(20)).toBeGreaterThan(0)
    }))
  })

  test('loads only complete packaged themes and attaches local lazy preview URLs', async () => {
    const fixture = await createBundledThemeFixture()
    const catalog = await loadBundledSlideThemeCatalog(fixture)

    expect(catalog).toEqual([
      expect.objectContaining({
        source: 'tylina-slides',
        spec: 'tylina:slides/canvas/atelier@4.0',
        name: 'Atelier',
        version: '4.0',
        categories: ['canvas'],
        template: {
          path: 'custom-canvas/atelier',
          entrypoint: 'demo.typ'
        },
        thumbnailUrl: './template-previews/slides/canvas/atelier.png'
      })
    ])
  })

  test('copies the trusted packaged theme rather than renderer-supplied paths', async () => {
    const fixture = await createBundledThemeFixture()
    const catalog = await loadBundledSlideThemeCatalog(fixture)
    const targetDirPath = join(fixture.skillsRootPath, '..', 'draft')
    const initialize = createBundledSlideThemeInitializer({
      skillsRootPath: fixture.skillsRootPath,
      loadCatalog: async () => catalog
    })
    const forgedTemplate: TemplateCatalogPackage = {
      ...catalog[0],
      template: {
        path: '../../outside',
        entrypoint: 'outside.typ'
      }
    }

    await expect(initialize(forgedTemplate, targetDirPath)).resolves.toBe('demo.typ')
    await expect(readFile(join(targetDirPath, 'demo.typ'), 'utf8'))
      .resolves.toBe('#import "template.typ": *\n= Demo\n')
    await expect(readFile(join(targetDirPath, 'assets', 'mark.svg'), 'utf8'))
      .resolves.toBe('<svg />')
  })

  test('rejects a bundled theme spec that is not in the trusted catalog', async () => {
    const fixture = await createBundledThemeFixture()
    const catalog = await loadBundledSlideThemeCatalog(fixture)
    const initialize = createBundledSlideThemeInitializer({
      skillsRootPath: fixture.skillsRootPath,
      loadCatalog: async () => catalog
    })

    await expect(initialize({
      ...catalog[0],
      spec: 'tylina:slides/canvas/not-packaged@4.0'
    }, join(fixture.skillsRootPath, '..', 'unknown'))).rejects.toThrow(
      'Unknown bundled slide theme'
    )
  })
})

async function createBundledThemeFixture(): Promise<{
  skillsRootPath: string
  previewRootPath: string
}> {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-bundled-slides-'))
  const skillsRootPath = join(rootPath, 'skills')
  const previewRootPath = join(rootPath, 'previews')
  const themesRootPath = join(skillsRootPath, '_shared', 'slides', 'themes')

  for (const tier of BUNDLED_SLIDE_THEME_TIERS) {
    const themes = tier.tier === 'canvas'
      ? [
          {
            name: 'atelier',
            display_name: 'Atelier',
            style: 'Warm artist studio',
            best_for: 'Creative presentations',
            tags: ['creative']
          },
          {
            name: 'missing-demo',
            display_name: 'Missing Demo'
          }
        ]
      : []
    await writeFixtureFile(
      join(themesRootPath, tier.directory, 'index.json'),
      `${JSON.stringify({ version: '4.0', themes })}\n`
    )
  }

  const themePath = join(themesRootPath, 'custom-canvas', 'atelier')
  await writeFixtureFile(
    join(themePath, 'demo.typ'),
    '#import "template.typ": *\n= Demo\n'
  )
  await writeFixtureFile(join(themePath, 'template.typ'), '#let theme = (: )\n')
  await writeFixtureFile(join(themePath, 'theme.md'), '# Atelier\n')
  await writeFixtureFile(join(themePath, 'assets', 'mark.svg'), '<svg />')
  await writeFixtureFile(join(previewRootPath, 'canvas', 'atelier.png'), 'png')

  return { skillsRootPath, previewRootPath }
}

async function writeFixtureFile(path: string, contents: string): Promise<void> {
  const { mkdir } = await import('node:fs/promises')
  const { dirname } = await import('node:path')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, contents, 'utf8')
}
