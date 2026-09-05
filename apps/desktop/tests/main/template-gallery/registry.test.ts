import {
  mkdtemp,
  mkdir,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

import {
  createTemplatePackageResolver,
  createTemplateRegistry,
  type ResolvedTemplatePackage
} from '../../../src/main/template-gallery/registry'
import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

const universeTemplate: TemplateCatalogPackage = {
  source: 'typst-universe',
  spec: '@preview/example-paper:1.2.0',
  namespace: 'preview',
  name: 'example-paper',
  version: '1.2.0',
  authors: ['Ada'],
  license: 'MIT',
  description: 'Example paper',
  repository: 'https://example.test/example-paper',
  keywords: ['paper'],
  categories: ['paper'],
  disciplines: [],
  updatedAt: 1,
  template: {
    path: 'template',
    entrypoint: 'src/main.typ',
    thumbnail: 'thumbnail.png'
  },
  thumbnailUrl: 'https://packages.typst.org/preview/thumbnails/example-paper-1.2.0-small.webp'
}

const bundledTemplate: TemplateCatalogPackage = {
  ...universeTemplate,
  source: 'tylina-slides',
  spec: 'tylina:slides/plain/aurora@4.0',
  namespace: 'tylina',
  name: 'Aurora',
  version: '4.0',
  description: 'Built-in slide theme',
  repository: 'https://github.com/touying-typ/seaslides',
  categories: ['presentation', 'plain'],
  template: {
    path: 'custom-plain/aurora',
    entrypoint: 'demo.typ'
  },
  thumbnailUrl: './template-previews/slides/plain/aurora.png'
}

const scenarioTemplate: TemplateCatalogPackage = {
  ...bundledTemplate,
  source: 'tylina-scenarios',
  spec: 'tylina:scenario/cv/basic-resume@1709e90',
  name: 'Basic Resume',
  version: '1709e90',
  description: 'Built-in CV scenario',
  categories: ['cv', 'resume'],
  template: {
    path: 'cv/basic-resume',
    entrypoint: 'demo.typ'
  },
  thumbnailUrl: null
}

describe('template registry', () => {
  test('dispatches each catalog source to its owning resolver', async () => {
    const typstUniverse = vi.fn(async () => ({ source: 'universe' }) as never)
    const tylinaSlides = vi.fn(async () => ({ source: 'slides' }) as never)
    const tylinaScenarios = vi.fn(async () => ({ source: 'scenarios' }) as never)
    const resolveTemplate = createTemplatePackageResolver({
      typstUniverse,
      tylinaSlides,
      tylinaScenarios
    })

    await resolveTemplate(universeTemplate)
    await resolveTemplate(bundledTemplate)
    await resolveTemplate(scenarioTemplate)

    expect(typstUniverse).toHaveBeenCalledWith(universeTemplate)
    expect(tylinaSlides).toHaveBeenCalledWith(bundledTemplate)
    expect(tylinaScenarios).toHaveBeenCalledWith(scenarioTemplate)
  })

  test('coalesces one merged catalog snapshot for Gallery and Agent consumers', async () => {
    let now = 100
    const loadUniverseCatalog = vi.fn(async () => [universeTemplate])
    const loadBundledCatalog = vi.fn(async () => [scenarioTemplate, bundledTemplate])
    const registry = createTemplateRegistry({
      loadUniverseCatalog,
      loadBundledCatalog,
      resolveTemplate: vi.fn(),
      now: () => now,
      catalogTtlMs: 1_000
    })

    const [first, second] = await Promise.all([
      registry.loadCatalog(),
      registry.loadCatalog()
    ])
    expect(first).toBe(second)
    expect(first.map((template) => template.spec)).toEqual([
      bundledTemplate.spec,
      scenarioTemplate.spec,
      universeTemplate.spec
    ])
    expect(loadUniverseCatalog).toHaveBeenCalledOnce()
    expect(loadBundledCatalog).toHaveBeenCalledOnce()

    now = 1_101
    await registry.loadCatalog()
    expect(loadUniverseCatalog).toHaveBeenCalledTimes(2)
    expect(loadBundledCatalog).toHaveBeenCalledTimes(2)
  })

  test('inspects exact-version documentation, manifest, entry source, files, and thumbnail', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-template-inspect-'))
    const packageRootPath = join(rootPath, 'package')
    const templateRootPath = join(packageRootPath, 'template')
    const thumbnailPath = join(templateRootPath, 'thumbnail.png')
    await writeFixture(join(packageRootPath, 'typst.toml'), '[package]\nname = "example-paper"\n')
    await writeFixture(join(packageRootPath, 'README.md'), '# Exact 1.2.0\n')
    await writeFixture(join(templateRootPath, 'src', 'main.typ'), '= Template\n')
    await writeFixture(join(templateRootPath, 'assets', 'data.csv'), 'x,y\n')
    await writeFixture(thumbnailPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const resolved: ResolvedTemplatePackage = {
      packageRootPath,
      templateRootPath,
      entryPath: 'src/main.typ'
    }
    const resolveTemplate = vi.fn(async () => resolved)
    const registry = createTemplateRegistry({
      loadUniverseCatalog: async () => [universeTemplate],
      loadBundledCatalog: async () => [],
      resolveTemplate
    })

    const result = await registry.inspectTemplate({
      spec: universeTemplate.spec,
      include: ['documentation', 'manifest', 'entrypoint', 'files', 'thumbnail']
    })

    expect(resolveTemplate).toHaveBeenCalledWith(universeTemplate)
    expect(result).toMatchObject({
      available: true,
      template: universeTemplate,
      documentation: {
        path: 'README.md',
        content: '# Exact 1.2.0\n',
        truncated: false
      },
      manifest: {
        path: 'typst.toml',
        content: '[package]\nname = "example-paper"\n'
      },
      entrypoint: {
        path: 'src/main.typ',
        content: '= Template\n'
      },
      files: {
        paths: ['assets/data.csv', 'src/main.typ', 'thumbnail.png'],
        truncated: false
      },
      thumbnail: {
        path: 'thumbnail.png',
        mimeType: 'image/png',
        bytes: 4,
        base64: 'iVBORw=='
      }
    })
  })

  test('rejects unknown specs without resolving caller-controlled paths', async () => {
    const resolveTemplate = vi.fn()
    const registry = createTemplateRegistry({
      loadUniverseCatalog: async () => [universeTemplate],
      loadBundledCatalog: async () => [],
      resolveTemplate
    })

    await expect(registry.inspectTemplate({
      spec: '@preview/not-in-catalog:1.0.0',
      include: ['entrypoint']
    })).resolves.toEqual({
      available: false,
      spec: '@preview/not-in-catalog:1.0.0',
      error: 'Unknown template: @preview/not-in-catalog:1.0.0'
    })
    expect(resolveTemplate).not.toHaveBeenCalled()
  })

  test('does not hydrate package contents during catalog listing', async () => {
    const resolveTemplate = vi.fn()
    const registry = createTemplateRegistry({
      loadUniverseCatalog: async () => [universeTemplate],
      loadBundledCatalog: async () => [],
      resolveTemplate
    })

    await registry.loadCatalog()

    expect(resolveTemplate).not.toHaveBeenCalled()
  })

  test('accepts only official remote thumbnail assets before invoking the loader', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-template-thumbnail-'))
    const packageRootPath = join(rootPath, 'package')
    const templateRootPath = join(packageRootPath, 'template')
    await writeFixture(join(templateRootPath, 'src', 'main.typ'), '= Template\n')
    const loadRemoteThumbnail = vi.fn(async (url: string) => ({
      url,
      mimeType: 'image/webp',
      bytes: 1,
      sha256: 'thumbnail-sha256',
      base64: 'AA=='
    }))
    const resolveTemplate = async (): Promise<ResolvedTemplatePackage> => ({
      packageRootPath,
      templateRootPath,
      entryPath: 'src/main.typ'
    })
    const registry = createTemplateRegistry({
      loadUniverseCatalog: async () => [universeTemplate],
      loadBundledCatalog: async () => [],
      resolveTemplate,
      loadRemoteThumbnail
    })

    await expect(registry.inspectTemplate({
      spec: universeTemplate.spec,
      include: ['thumbnail']
    })).resolves.toMatchObject({
      available: true,
      thumbnail: {
        url: universeTemplate.thumbnailUrl,
        mimeType: 'image/webp'
      }
    })
    expect(loadRemoteThumbnail).toHaveBeenCalledWith(universeTemplate.thumbnailUrl)

    const unsafeTemplate = {
      ...universeTemplate,
      thumbnailUrl: 'https://example.test/thumbnail.webp'
    }
    const unsafeLoader = vi.fn(async () => ({
      mimeType: 'image/webp',
      bytes: 1,
      sha256: 'unsafe-thumbnail-sha256',
      base64: 'AA=='
    }))
    const unsafeRegistry = createTemplateRegistry({
      loadUniverseCatalog: async () => [unsafeTemplate],
      loadBundledCatalog: async () => [],
      resolveTemplate,
      loadRemoteThumbnail: unsafeLoader
    })
    await expect(unsafeRegistry.inspectTemplate({
      spec: unsafeTemplate.spec,
      include: ['thumbnail']
    })).resolves.toMatchObject({
      available: false,
      error: 'Template thumbnail URL is not an official preview asset'
    })
    expect(unsafeLoader).not.toHaveBeenCalled()
  })
})

async function writeFixture(path: string, value: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, value)
}
