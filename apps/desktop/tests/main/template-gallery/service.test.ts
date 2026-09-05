import { mkdtemp, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test, vi } from 'vitest'

import {
  createTemplatePackageInitializer,
  createTemplateGalleryService,
  type TemplateCatalogPackage
} from '../../../src/main/template-gallery/service'

const templatePackage: TemplateCatalogPackage = {
  source: 'typst-universe',
  spec: '@preview/example-paper:1.2.0',
  namespace: 'preview',
  name: 'example-paper',
  version: '1.2.0',
  authors: ['Ada <@ada>'],
  license: 'MIT',
  description: 'An example paper template.',
  repository: 'https://example.test/paper',
  keywords: ['paper'],
  categories: ['paper'],
  disciplines: ['computer-science'],
  updatedAt: 1_782_892_800,
  template: {
    path: 'template',
    entrypoint: 'main.typ',
    thumbnail: 'thumbnail.png'
  },
  thumbnailUrl:
    'https://packages.typst.org/preview/thumbnails/example-paper-1.2.0-small.webp'
}

const bundledSlideTheme: TemplateCatalogPackage = {
  ...templatePackage,
  source: 'tylina-slides',
  spec: 'tylina:slides/plain/aurora@4.0',
  namespace: 'tylina',
  name: 'Aurora',
  version: '4.0',
  description: 'Built-in slide theme.',
  categories: ['presentation', 'plain'],
  template: {
    path: 'custom-plain/aurora',
    entrypoint: 'demo.typ'
  },
  thumbnailUrl: './template-previews/slides/plain/aurora.png'
}

const bundledScenario: TemplateCatalogPackage = {
  ...bundledSlideTheme,
  source: 'tylina-scenarios',
  spec: 'tylina:scenario/poster/postercise-better-poster@1709e90',
  name: 'Postercise Better Poster',
  version: '1709e90',
  categories: ['poster', 'landscape'],
  template: {
    path: 'poster/postercise',
    entrypoint: 'demo.typ'
  },
  thumbnailUrl: null
}

describe('template gallery service', () => {
  test('dispatches initialization to the exact template collection', async () => {
    const typstUniverse = vi.fn(async () => 'universe.typ')
    const tylinaSlides = vi.fn(async () => 'slides.typ')
    const tylinaScenarios = vi.fn(async () => 'scenario.typ')
    const initialize = createTemplatePackageInitializer({
      typstUniverse,
      tylinaSlides,
      tylinaScenarios
    })

    await expect(initialize(templatePackage, '/target')).resolves.toBe('universe.typ')
    await expect(initialize(bundledSlideTheme, '/target')).resolves.toBe('slides.typ')
    await expect(initialize(bundledScenario, '/target')).resolves.toBe('scenario.typ')
    expect(typstUniverse).toHaveBeenCalledWith(templatePackage, '/target')
    expect(tylinaSlides).toHaveBeenCalledWith(bundledSlideTheme, '/target')
    expect(tylinaScenarios).toHaveBeenCalledWith(bundledScenario, '/target')
  })

  test('uses the shared registry catalog instead of maintaining a second snapshot', async () => {
    const loadCatalog = vi.fn(async () => [bundledSlideTheme, templatePackage])
    const fetchPackageIndex = vi.fn()
    const service = createTemplateGalleryService({
      loadCatalog,
      fetchPackageIndex
    })

    await expect(service.loadCatalog()).resolves.toEqual([
      bundledSlideTheme,
      templatePackage
    ])
    expect(loadCatalog).toHaveBeenCalledOnce()
    expect(fetchPackageIndex).not.toHaveBeenCalled()
  })

  test('loads latest Typst Universe template packages without inventing local metadata', async () => {
    const service = createTemplateGalleryService({
      fetchPackageIndex: async () => [
        {
          name: 'example-paper',
          version: '1.0.0',
          authors: ['Old'],
          license: 'MIT',
          description: 'Old version',
          repository: 'https://example.test/old',
          keywords: [],
          categories: ['paper'],
          disciplines: [],
          updatedAt: 10,
          template: { path: 'template', entrypoint: 'main.typ' }
        },
        {
          name: 'example-paper',
          version: '1.2.0',
          authors: ['Ada <@ada>'],
          license: 'MIT',
          description: 'An example paper template.',
          repository: 'https://example.test/paper',
          keywords: ['paper'],
          categories: ['paper'],
          disciplines: ['computer-science'],
          updatedAt: 1_782_892_800,
          template: { path: 'template', entrypoint: 'main.typ', thumbnail: 'thumbnail.png' }
        },
        {
          name: 'library-only',
          version: '0.1.0',
          authors: [],
          license: 'MIT',
          description: 'Not a template',
          repository: '',
          keywords: [],
          categories: [],
          updatedAt: 10
        }
      ],
      now: () => 1_782_892_801
    })

    await expect(service.loadCatalog()).resolves.toEqual([templatePackage])
  })

  test('keeps packaged slide themes available when the Universe catalog is offline', async () => {
    const service = createTemplateGalleryService({
      fetchPackageIndex: async () => {
        throw new Error('offline')
      },
      loadBundledCatalog: async () => [bundledSlideTheme]
    })

    await expect(service.loadCatalog()).resolves.toEqual([bundledSlideTheme])
  })

  test('initializes a template as an untitled draft by copying the whole template directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-template-draft-'))
    const initializeTemplatePackage = vi.fn(async (
      _template: TemplateCatalogPackage,
      targetDir: string
    ) => {
      await serviceTestWriteFile(join(targetDir, 'main.typ'), '= Template\n')
      await serviceTestWriteFile(join(targetDir, 'lib.typ'), '#let helper = 1\n')
      await serviceTestWriteFile(join(targetDir, 'images', 'logo.svg'), '<svg />')
      await serviceTestWriteFile(join(targetDir, 'data.csv'), 'x,y\n')
      return 'main.typ'
    })
    const service = createTemplateGalleryService({
      draftsDirPath: join(dir, 'v1', 'drafts'),
      templateStateFilePath: join(dir, 'v1', 'templates.json'),
      initializeTemplatePackage,
      now: () => new Date(2026, 6, 7, 11, 22, 33).getTime()
    })

    const result = await service.initializeAsDraft(templatePackage)
    const draftRoot = result.workspace.rootPath
    expect(draftRoot).toMatch(/^\/drafts\/20260707-112233-/u)

    expect(initializeTemplatePackage).toHaveBeenCalledWith(
      templatePackage,
      join(dir, 'v1', 'drafts', basename(draftRoot))
    )
    expect(result.workspace.mainFilePath).toBe(`${draftRoot}/main.typ`)
    expect(Object.keys(result.workspace.files).sort()).toEqual([
      `${draftRoot}/data.csv`,
      `${draftRoot}/images/logo.svg`,
      `${draftRoot}/lib.typ`,
      `${draftRoot}/main.typ`
    ])
    expect(result.workspace.files[`${draftRoot}/data.csv`]?.contents).toBe('x,y\n')
    expect(result.workspace.files[`${draftRoot}/images/logo.svg`]?.contents)
      .toBe('<svg />')
    expect(result.workspace.resources).toEqual({})
    await expect(readFile(join(dir, 'v1', 'templates.json'), 'utf8')).resolves.toContain(
      '@preview/example-paper:1.2.0'
    )
    const second = await service.initializeAsDraft(templatePackage)
    expect(second.workspace.rootPath).not.toBe(draftRoot)
  })

  test('initializes a template into a chosen folder and opens the entrypoint as workspace main file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-template-folder-'))
    const projectDir = join(dir, 'created-paper')
    const initializeTemplatePackage = vi.fn(async (
      _template: TemplateCatalogPackage,
      targetDir: string
    ) => {
      await serviceTestWriteFile(join(targetDir, 'main.typ'), '= Project\n')
      await serviceTestWriteFile(join(targetDir, 'assets', 'logo.png'), 'png')
      return 'main.typ'
    })
    const service = createTemplateGalleryService({
      templateStateFilePath: join(dir, 'v1', 'templates.json'),
      selectTemplateProjectFolder: async () => projectDir,
      initializeTemplatePackage,
      now: () => new Date(2026, 6, 7, 11, 22, 40).getTime()
    })

    const result = await service.initializeInFolder(templatePackage)

    expect(initializeTemplatePackage).toHaveBeenCalledWith(
      templatePackage,
      projectDir
    )
    expect(result?.workspace.rootPath).toBe(projectDir)
    expect(result?.workspace.mainFilePath).toBe(join(projectDir, 'main.typ'))
    expect(Object.keys(result?.workspace.resources ?? {})).toEqual([
      join(projectDir, 'assets', 'logo.png')
    ])
    expect(result?.recentEntry.kind).toBe('workspace')
    await expect(readFile(join(dir, 'v1', 'templates.json'), 'utf8')).resolves.toContain(
      '@preview/example-paper:1.2.0'
    )
  })

  test('persists template favorites separately from workspace recents', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-template-favorites-'))
    const service = createTemplateGalleryService({
      templateStateFilePath: join(dir, 'v1', 'templates.json'),
      now: () => 1
    })

    await service.setFavorite(templatePackage, true)
    await service.recordTemplateRecent(templatePackage)

    await expect(service.loadState()).resolves.toMatchObject({
      favoriteTemplateSpecs: ['@preview/example-paper:1.2.0'],
      favoriteTemplates: [
        {
          spec: '@preview/example-paper:1.2.0',
          name: 'example-paper',
          version: '1.2.0'
        }
      ],
      recentTemplates: [
        {
          spec: '@preview/example-paper:1.2.0',
          name: 'example-paper',
          version: '1.2.0'
        }
      ]
    })
  })

  test('hydrates legacy favorite specs into menu-ready favorite entries from the catalog', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-template-menu-favorites-'))
    const templateStateFilePath = join(dir, 'v1', 'templates.json')
    await serviceTestWriteFile(
      templateStateFilePath,
      JSON.stringify({
        version: 1,
        updatedAt: 10,
        favoriteTemplateSpecs: ['@preview/example-paper:1.2.0'],
        recentTemplates: []
      })
    )
    const service = createTemplateGalleryService({
      templateStateFilePath,
      fetchPackageIndex: async () => [templatePackage],
      now: () => 20
    })

    await expect(service.loadMenuState()).resolves.toMatchObject({
      favoriteTemplateSpecs: ['@preview/example-paper:1.2.0'],
      favoriteTemplates: [
        {
          spec: '@preview/example-paper:1.2.0',
          name: 'example-paper',
          version: '1.2.0'
        }
      ]
    })
    await expect(readFile(templateStateFilePath, 'utf8')).resolves.toContain(
      '"favoriteTemplates"'
    )
  })
})

async function serviceTestWriteFile(path: string, contents: string): Promise<void> {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { dirname } = await import('node:path')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, contents, 'utf8')
}
