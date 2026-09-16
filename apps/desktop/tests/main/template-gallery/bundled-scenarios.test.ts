import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createBundledScenarioInitializer,
  createBundledScenarioResolver,
  loadBundledScenarioCatalog
} from '@tylina/templates/node/bundled-scenarios'
import {
  createTemplateWorkspaceMaterializer
} from '../../../src/main/template-gallery/materializer'

const desktopRootPath = fileURLToPath(new URL('../../../', import.meta.url))
const resourceRootPath = join(
  desktopRootPath,
  '..',
  '..',
  'integrations',
  'tylina-skill',
  'resources'
)
const skillsRootPath = join(
  desktopRootPath,
  '..',
  '..',
  'integrations',
  'tylina-skill',
  'skills'
)
const previewRootPath = join(resourceRootPath, 'template-previews', 'scenarios')

describe('bundled scenario templates', () => {
  test('ships a rendered preview and one scenario category for every template', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const publicRootUrl = pathToFileURL(`${resourceRootPath}${sep}`)

    expect(catalog).toHaveLength(30)
    expect(new Set(catalog.map((template) => template.source))).toEqual(
      new Set(['tylina-scenarios'])
    )
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/academic/research-paper@1.0.0',
      authors: ['Tylina contributors'],
      repository: 'https://github.com/tylina/tylina-skill',
      categories: ['academic'],
      keywords: expect.arrayContaining(['paper', 'bibliography']),
      template: {
        path: 'academic/research-paper',
        entrypoint: 'main.typ'
      },
      thumbnailUrl: './template-previews/scenarios/academic/research-paper.png'
    }))
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/tables/data-table@1.0.0',
      authors: ['Tylina contributors'],
      repository: 'https://github.com/tylina/tylina-skill',
      categories: ['tables'],
      keywords: expect.arrayContaining(['table', 'comparison', 'data']),
      template: {
        path: 'tables/data-table',
        entrypoint: 'main.typ'
      },
      thumbnailUrl: './template-previews/scenarios/tables/data-table.png'
    }))
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/cv/basic-resume@1709e90',
      categories: ['cv'],
      keywords: expect.arrayContaining(['resume', 'professional-resume']),
      template: {
        path: 'cv/basic-resume',
        entrypoint: 'demo.typ'
      },
      thumbnailUrl: './template-previews/scenarios/cv/basic-resume.png'
    }))
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/poster/peace-of-posters-three-column@1709e90',
      categories: ['poster'],
      keywords: expect.arrayContaining(['a0', 'landscape']),
      template: {
        path: 'poster/peace-of-posters',
        entrypoint: 'demo-three-column.typ'
      },
      thumbnailUrl:
        './template-previews/scenarios/poster/peace-of-posters-three-column.png'
    }))
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/social-cover/guizang-field-journal@1709e90',
      categories: ['social-cover'],
      keywords: expect.arrayContaining(['portrait-cover']),
      template: {
        path: 'social-cover/guizang-field-journal',
        entrypoint: 'demo.typ'
      },
      thumbnailUrl:
        './template-previews/scenarios/social-cover/guizang-field-journal.png'
    }))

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

  test('materializes a complete multi-file paper workspace', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const template = catalog.find((candidate) =>
      candidate.spec === 'tylina:scenario/academic/research-paper@1.0.0'
    )
    if (!template) throw new Error('Missing research paper scenario')
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-paper-init-'))
    const targetDirPath = join(rootPath, 'target')
    const initialize = createBundledScenarioInitializer({
      skillsRootPath,
      loadCatalog: async () => catalog
    })

    await expect(initialize(template, targetDirPath)).resolves.toBe('main.typ')
    await expect(readFile(join(targetDirPath, 'paper.typ'), 'utf8'))
      .resolves.toContain('#let research-paper')
    await expect(readFile(join(targetDirPath, 'references.bib'), 'utf8'))
      .resolves.toContain('@online{typst-docs')
  })

  test('materializes a reusable data-table workspace', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const template = catalog.find((candidate) =>
      candidate.spec === 'tylina:scenario/tables/data-table@1.0.0'
    )
    if (!template) throw new Error('Missing data table scenario')
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-table-init-'))
    const targetDirPath = join(rootPath, 'target')
    const initialize = createBundledScenarioInitializer({
      skillsRootPath,
      loadCatalog: async () => catalog
    })

    await expect(initialize(template, targetDirPath)).resolves.toBe('main.typ')
    await expect(readFile(join(targetDirPath, 'table-style.typ'), 'utf8'))
      .resolves.toContain('#let data-table')
    await expect(readFile(join(targetDirPath, 'README.md'), 'utf8'))
      .resolves.toContain('Keep every supplied value')
  })

  test('copies the complete trusted leaf and ignores renderer-supplied paths', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const template = catalog.find((candidate) =>
      candidate.spec === 'tylina:scenario/social-cover/guizang-field-journal@1709e90'
    )
    if (!template) throw new Error('Missing field journal scenario')
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-scenario-init-'))
    const targetDirPath = join(rootPath, 'target')
    const initialize = createBundledScenarioInitializer({
      skillsRootPath,
      loadCatalog: async () => catalog
    })

    await expect(initialize({
      ...template,
      template: { path: '../../outside', entrypoint: 'outside.typ' }
    }, targetDirPath)).resolves.toBe('demo.typ')
    await expect(readFile(join(targetDirPath, 'template.typ'), 'utf8'))
      .resolves.toContain('#let guizang-field-journal-cover')
    expect((await readFile(join(targetDirPath, 'assets', 'alpine-ridge.jpg'))).length)
      .toBeGreaterThan(500_000)
  })

  test('resolves the local preview for exact-version Agent inspection', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const template = catalog.find((candidate) =>
      candidate.spec === 'tylina:scenario/poster/peace-of-posters-three-column@1709e90'
    )
    if (!template) throw new Error('Missing three-column poster scenario')
    const resolveTemplate = createBundledScenarioResolver({
      skillsRootPath,
      loadCatalog: async () => catalog,
      previewRootPath
    })

    await expect(resolveTemplate(template)).resolves.toMatchObject({
      entryPath: 'demo-three-column.typ',
      thumbnailPath: join(
        previewRootPath,
        'poster',
        'peace-of-posters-three-column.png'
      )
    })
  })

  test('materializes a conflicting scenario under templates without changing existing source', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const spec = 'tylina:scenario/cv/basic-resume@1709e90'
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-scenario-materialize-'))
    const workspaceRootPath = join(rootPath, 'workspace')
    await mkdir(workspaceRootPath)
    await writeFile(join(workspaceRootPath, 'demo.typ'), '= Existing work\n', 'utf8')
    const loadCatalog = async () => catalog
    const materializer = createTemplateWorkspaceMaterializer({
      loadCatalog,
      resolveTemplate: createBundledScenarioResolver({
        skillsRootPath,
        loadCatalog
      })
    })

    await expect(materializer.materialize({
      spec,
      workspaceRootPath
    })).resolves.toMatchObject({
      available: true,
      destination: 'templates/basic-resume',
      entrypoint: 'templates/basic-resume/demo.typ',
      relocated: true,
      avoidedConflicts: ['demo.typ']
    })
    await expect(readFile(join(workspaceRootPath, 'demo.typ'), 'utf8'))
      .resolves.toBe('= Existing work\n')
    await expect(readFile(
      join(workspaceRootPath, 'templates', 'basic-resume', 'demo.typ'),
      'utf8'
    )).resolves.toContain('@preview/basic-resume:0.2.9')
  })

  test('rejects a scenario spec outside the trusted catalog', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    const resolveTemplate = createBundledScenarioResolver({
      skillsRootPath,
      loadCatalog: async () => catalog
    })

    await expect(resolveTemplate({
      ...catalog[0],
      spec: 'tylina:scenario/cv/not-packaged@1709e90'
    })).rejects.toThrow('Unknown bundled scenario template')
  })
})
