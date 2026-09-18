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

const skillResourceReader = (
  skillMap: object,
  packages: object[] = []
) => vi.fn(async ({ path }: { path: string }) => ({
  available: true as const,
  path,
  mediaType: 'application/json' as const,
  bytes: 1,
  content: JSON.stringify(path.endsWith('/index.json')
    ? { packages }
    : skillMap)
}))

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
  const readSkillResource = skillResourceReader({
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
  expect(readSkillResource).toHaveBeenCalledWith({
    path: '_shared/packages/index.json'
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
  expect(readSkillResource).toHaveBeenCalledTimes(2)
})

test('searches localized capability terms from curated recipes', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('tiaoma', {
      description: 'Barcode generator',
      repository: 'https://github.com/Enter-tainer/zint-wasi'
    })],
    readSkillResource: skillResourceReader({
      default_paths: ['typst-authoring/SKILL.md'],
      category_routes: {},
      discipline_routes: {},
      package_routes: {
        tiaoma: {
          skill_paths: ['typst-office/SKILL.md'],
          recipe_path: '_shared/packages/tiaoma/README.md'
        }
      }
    }, [{
      name: 'tiaoma',
      search_terms: ['二维码', '条形码'],
      readme_path: 'tiaoma/README.md',
      demo_path: 'tiaoma/demo.typ'
    }])
  })

  await expect(tools.listPackages({
    query: '二维码',
    offset: 0,
    limit: 12
  })).resolves.toMatchObject({
    available: true,
    matchedCount: 1,
    packages: [{
      name: 'tiaoma',
      repository: 'https://github.com/Enter-tainer/zint-wasi',
      universeUrl: 'https://typst.app/universe/package/tiaoma',
      recipePath: '_shared/packages/tiaoma/README.md',
      demoPath: '_shared/packages/tiaoma/demo.typ'
    }]
  })
})

test('uses broad category and discipline routes only without an exact package route', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('melody-kit', {
      categories: ['visualization'],
      disciplines: ['music']
    })],
    readSkillResource: skillResourceReader({
      default_paths: ['typst-authoring/SKILL.md'],
      category_routes: { visualization: ['typst-charts/SKILL.md'] },
      discipline_routes: { music: ['typst-music/SKILL.md'] },
      package_routes: {}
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

test('keeps official package discovery available when optional bundled routing is invalid', async () => {
  const readSkillResource = vi.fn(async ({ path }: { path: string }) => ({
    available: true as const,
    path,
    mediaType: 'application/json' as const,
    bytes: 1,
    content: '{invalid'
  }))
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('example', { description: 'Still discoverable' })],
    readSkillResource
  })

  await expect(tools.listPackages({ query: 'example', offset: 0, limit: 12 }))
    .resolves.toMatchObject({
      available: true,
      routingAvailable: false,
      localizedSearchAvailable: false,
      packages: [{ name: 'example', skillPaths: [] }]
    })
})

test('retries optional bundled routing after a transient resource read failure', async () => {
  const resources = {
    '_shared/packages/skill-map.json': JSON.stringify({
      default_paths: ['typst-authoring/SKILL.md'],
      category_routes: {},
      discipline_routes: {},
      package_routes: {
        scoryst: {
          skill_paths: ['typst-music/SKILL.md'],
          recipe_path: '_shared/packages/scoryst/README.md'
        }
      }
    }),
    '_shared/packages/index.json': JSON.stringify({
      packages: [{
        name: 'scoryst',
        search_terms: ['乐谱'],
        readme_path: 'scoryst/README.md',
        demo_path: 'scoryst/demo.typ'
      }]
    })
  } as const
  const attempts = new Map<string, number>()
  const readSkillResource = vi.fn(async ({ path }: { path: string }) => {
    const count = (attempts.get(path) ?? 0) + 1
    attempts.set(path, count)
    if (count === 1) return {
      available: false as const,
      path,
      error: 'Resource is warming up'
    }
    return {
      available: true as const,
      path,
      mediaType: 'application/json' as const,
      bytes: resources[path as keyof typeof resources].length,
      content: resources[path as keyof typeof resources]
    }
  })
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('scoryst', {
      description: 'Music engraving from ABC and MusicXML'
    })],
    readSkillResource
  })

  await expect(tools.listPackages({ query: 'scoryst', offset: 0, limit: 12 }))
    .resolves.toMatchObject({
      available: true,
      routingAvailable: false,
      localizedSearchAvailable: false,
      packages: [{ name: 'scoryst', skillPaths: [] }]
    })
  await expect(tools.listPackages({ query: '乐谱', offset: 0, limit: 12 }))
    .resolves.toMatchObject({
      available: true,
      routingAvailable: true,
      localizedSearchAvailable: true,
      packages: [{
        name: 'scoryst',
        skillPaths: ['typst-authoring/SKILL.md', 'typst-music/SKILL.md'],
        recipePath: '_shared/packages/scoryst/README.md',
        demoPath: '_shared/packages/scoryst/demo.typ'
      }]
    })
  expect(readSkillResource).toHaveBeenCalledTimes(4)
})

test('bounds selected package metadata without changing exact identity', async () => {
  const tools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog: async () => [entry('large', {
      description: 'd'.repeat(10_000),
      authors: Array.from({ length: 100 }, (_, index) => `author-${index}-${'x'.repeat(1_000)}`),
      repository: `https://example.test/${'r'.repeat(10_000)}`
    })]
  })
  const result = await tools.listPackages({ query: 'large', offset: 0, limit: 12 })
  expect(result).toMatchObject({
    available: true,
    packages: [{
      spec: '@preview/large:1.0.0',
      name: 'large',
      description: 'd'.repeat(4_096),
      repository: null,
      metadataTruncated: true
    }]
  })
  if (!result.available) throw new Error('expected package result')
  expect(result.packages[0].authors).toHaveLength(32)
  expect(result.packages[0].authors.every((author) => author.length <= 512)).toBe(true)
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
    readSkillResource: skillResourceReader({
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
