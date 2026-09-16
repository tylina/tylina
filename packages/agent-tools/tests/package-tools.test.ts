import { expect, test, vi } from 'vitest'
import { createTylinaMcpPackageToolMethods } from '@tylina/agent-tools/package-tools'
import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'

const entry = (
  name: string,
  overrides: Partial<TypstPackageCatalogEntry> = {}
): TypstPackageCatalogEntry => ({
  spec: `@preview/${name}:1.0.0`,
  namespace: 'preview',
  name,
  version: '1.0.0',
  entrypoint: 'lib.typ',
  authors: ['Ada'],
  license: 'MIT',
  description: '',
  homepage: null,
  repository: null,
  keywords: [],
  categories: [],
  disciplines: [],
  compiler: '0.15.0',
  updatedAt: 1,
  template: null,
  ...overrides
})

test('searches package metadata and returns focused Skill routes', async () => {
  const loadPackageCatalog = vi.fn(async () => [
    entry('scoryst', {
      description: 'Music engraving from ABC and MusicXML',
      homepage: 'https://example.test/scoryst',
      repository: 'https://github.com/example/scoryst',
      categories: ['visualization'],
      disciplines: ['music']
    }),
    entry('paper-kit', { categories: ['paper'] })
  ])
  const readSkillResource = vi.fn(async () => ({
    available: true as const,
    path: '_shared/packages/skill-map.json',
    mediaType: 'application/json' as const,
    bytes: 1,
    content: JSON.stringify({
      default_paths: ['typst-authoring/SKILL.md'],
      category_routes: {
        visualization: ['typst-charts/SKILL.md']
      },
      discipline_routes: {
        music: ['typst-music/SKILL.md']
      },
      package_routes: {
        scoryst: {
          skill_paths: ['typst-music/SKILL.md'],
          recipe_path: '_shared/packages/scoryst/README.md'
        }
      }
    })
  }))
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog,
    readSkillResource
  })

  await expect(tools.listPackages({
    query: 'music xml',
    offset: 0,
    limit: 12
  })).resolves.toMatchObject({
    available: true,
    catalogCount: 2,
    matchedCount: 1,
    packages: [{
      name: 'scoryst',
      homepage: 'https://example.test/scoryst',
      repository: 'https://github.com/example/scoryst',
      universeUrl: 'https://typst.app/universe/package/scoryst',
      skillPaths: [
        'typst-authoring/SKILL.md',
        'typst-music/SKILL.md'
      ],
      recipePath: '_shared/packages/scoryst/README.md'
    }]
  })
  expect(readSkillResource).toHaveBeenCalledWith({
    path: '_shared/packages/skill-map.json'
  })

  await expect(tools.listPackages({
    query: 'scoryst engraving',
    offset: 0,
    limit: 12
  })).resolves.toMatchObject({
    available: true,
    matchedCount: 1,
    packages: [{ name: 'scoryst' }]
  })

  await tools.listPackages({ category: 'paper', offset: 0, limit: 12 })
  expect(loadPackageCatalog).toHaveBeenCalledTimes(1)
  expect(readSkillResource).toHaveBeenCalledTimes(1)
})

test('uses broad category and discipline routes only without an exact package route', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('melody-kit', {
      categories: ['visualization'],
      disciplines: ['music']
    })],
    readSkillResource: async () => ({
      available: true as const,
      path: '_shared/packages/skill-map.json',
      mediaType: 'application/json' as const,
      bytes: 1,
      content: JSON.stringify({
        default_paths: ['typst-authoring/SKILL.md'],
        category_routes: { visualization: ['typst-charts/SKILL.md'] },
        discipline_routes: { music: ['typst-music/SKILL.md'] },
        package_routes: {}
      })
    })
  })

  await expect(tools.listPackages({
    query: 'melody-kit',
    offset: 0,
    limit: 1
  })).resolves.toMatchObject({
    available: true,
    packages: [{
      skillPaths: [
        'typst-authoring/SKILL.md',
        'typst-charts/SKILL.md',
        'typst-music/SKILL.md'
      ]
    }]
  })
})

test('reports package index failures without fabricating an empty catalog', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => {
      throw new Error('Network unavailable')
    }
  })

  await expect(tools.listPackages({ offset: 0, limit: 12 })).resolves.toEqual({
    available: false,
    source: 'typst-universe',
    sourceUrl: 'https://packages.typst.org/preview/index.json',
    error: 'Network unavailable'
  })
})

test('inspects one exact package and applies the same focused Skill route', async () => {
  const packageEntry = entry('scoryst', {
    entrypoint: 'src/lib.typ',
    disciplines: ['music']
  })
  const inspectPackage = vi.fn(async () => ({
    available: true as const,
    package: packageEntry,
    source: {
      path: 'src/lib.typ',
      mediaType: 'text/x-typst' as const,
      bytes: 17,
      content: '#let score = 1\n',
      truncated: false
    }
  }))
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [packageEntry],
    inspectPackage,
    readSkillResource: async () => ({
      available: true as const,
      path: '_shared/packages/skill-map.json',
      mediaType: 'application/json' as const,
      bytes: 1,
      content: JSON.stringify({
        default_paths: ['typst-authoring/SKILL.md'],
        category_routes: {},
        discipline_routes: { music: ['typst-music/SKILL.md'] },
        package_routes: {
          scoryst: {
            skill_paths: ['typst-music/SKILL.md'],
            recipe_path: '_shared/packages/scoryst/README.md'
          }
        }
      })
    })
  })

  await expect(tools.inspectPackage({
    spec: packageEntry.spec,
    include: ['source'],
    path: 'src/lib.typ'
  })).resolves.toMatchObject({
    available: true,
    package: {
      spec: packageEntry.spec,
      skillPaths: ['typst-authoring/SKILL.md', 'typst-music/SKILL.md'],
      recipePath: '_shared/packages/scoryst/README.md'
    },
    source: { path: 'src/lib.typ' }
  })
  expect(inspectPackage).toHaveBeenCalledWith({
    spec: packageEntry.spec,
    include: ['source'],
    path: 'src/lib.typ'
  }, undefined)
})

test('does not advertise package inspection without a real resolver', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('example')]
  })
  await expect(tools.inspectPackage({
    spec: '@preview/example:1.0.0',
    include: ['files']
  })).resolves.toEqual({
    available: false,
    spec: '@preview/example:1.0.0',
    error: 'Tylina package inspection is unavailable'
  })
})
