import { describe, expect, test, vi } from 'vitest'
import {
  inspectResolvedPackage,
  type ResolvedPackageSource
} from '@tylina/templates/package-inspection'
import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'
import { createPackageInspector } from '@tylina/templates/package-inspector'

const entry: TypstPackageCatalogEntry = {
  spec: '@preview/example:1.2.3',
  namespace: 'preview',
  name: 'example',
  version: '1.2.3',
  entrypoint: 'src/lib.typ',
  authors: ['Ada'],
  license: 'MIT',
  description: 'Example',
  homepage: null,
  repository: null,
  keywords: [],
  categories: [],
  disciplines: [],
  compiler: '0.15.0',
  updatedAt: 1,
  template: null
}

function source(values: Record<string, string | Uint8Array>): ResolvedPackageSource {
  const files = new Map(Object.entries(values).map(([path, value]) => [
    path,
    typeof value === 'string' ? new TextEncoder().encode(value) : value
  ]))
  return {
    entrypoint: 'src/lib.typ',
    async readFile(path, maximumBytes) {
      const bytes = files.get(path)
      return bytes
        ? {
            path,
            bytes: bytes.byteLength,
            prefix: bytes.slice(0, maximumBytes) as Uint8Array<ArrayBuffer>
          }
        : null
    },
    async listFiles({ limit, maxDepth }) {
      const available = [...files.keys()]
        .filter((path) => path.split('/').length - 1 <= maxDepth)
        .sort()
      return {
        paths: available.slice(0, limit),
        truncated: available.length > limit
      }
    }
  }
}

describe('package inspection', () => {
  test('resolves only an exact version present in the official catalog snapshot', async () => {
    const loadCatalog = vi.fn(async () => [entry])
    const inspect = createPackageInspector({
      loadCatalog,
      resolvePackage: async () => source({ 'src/lib.typ': 'body' })
    })
    await expect(inspect({
      spec: '@preview/example:9.9.9',
      include: ['files']
    })).rejects.toThrow(/Unknown exact package version/u)
    await expect(inspect({
      spec: entry.spec,
      include: ['files']
    })).resolves.toMatchObject({ available: true, package: { spec: entry.spec } })
    expect(loadCatalog).toHaveBeenCalledTimes(1)
  })

  test('reads bounded exact-version evidence without exposing a package root', async () => {
    const resolvePackage = vi.fn(async () => source({
      'typst.toml': '[package]\nentrypoint = "src/lib.typ"\n',
      'README.md': '# Exact package\n',
      'src/lib.typ': '#let answer = 42\n',
      'src/helper.typ': '#let helper = true\n'
    }))

    const result = await inspectResolvedPackage({
      entry,
      request: {
        spec: entry.spec,
        include: ['documentation', 'manifest', 'entrypoint', 'files']
      },
      resolvePackage
    })

    expect(result).toMatchObject({
      available: true,
      package: { spec: entry.spec },
      documentation: { path: 'README.md', content: '# Exact package\n' },
      manifest: { path: 'typst.toml' },
      entrypoint: { path: 'src/lib.typ', content: '#let answer = 42\n' },
      files: {
        paths: ['README.md', 'src/helper.typ', 'src/lib.typ', 'typst.toml'],
        truncated: false
      }
    })
    expect(result).not.toHaveProperty('rootPath')
    expect(resolvePackage).toHaveBeenCalledWith(entry, undefined)
  })

  test('reads one explicit source path and rejects traversal or implicit source reads', async () => {
    const resolved = source({
      'src/lib.typ': '#let answer = 42\n'
    })
    await expect(inspectResolvedPackage({
      entry,
      request: {
        spec: entry.spec,
        include: ['source'],
        path: 'src/lib.typ'
      },
      resolvePackage: async () => resolved
    })).resolves.toMatchObject({
      source: { path: 'src/lib.typ', mediaType: 'text/x-typst' }
    })

    await expect(inspectResolvedPackage({
      entry,
      request: { spec: entry.spec, include: ['source'], path: '../secret' },
      resolvePackage: async () => resolved
    })).rejects.toThrow(/outside/u)
    await expect(inspectResolvedPackage({
      entry,
      request: { spec: entry.spec, include: ['files'], path: 'src/lib.typ' },
      resolvePackage: async () => resolved
    })).rejects.toThrow(/requires the source section/u)
  })

  test('rejects catalog and manifest identity drift before returning source', async () => {
    await expect(inspectResolvedPackage({
      entry,
      request: { spec: entry.spec, include: ['entrypoint'] },
      resolvePackage: async () => ({
        ...source({ 'other.typ': 'wrong' }),
        entrypoint: 'other.typ'
      })
    })).rejects.toThrow(/does not match the catalog entrypoint/u)
  })

  test('rejects binary text and preserves the byte bound', async () => {
    const binary = new Uint8Array([0xff, 0xfe, 0xfd])
    await expect(inspectResolvedPackage({
      entry,
      request: { spec: entry.spec, include: ['source'], path: 'binary.dat' },
      resolvePackage: async () => source({ 'binary.dat': binary })
    })).rejects.toThrow(/not valid UTF-8/u)
  })
})
