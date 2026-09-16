import { afterEach, describe, expect, test, vi } from 'vitest'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTinymistPackageInspector } from '@tylina/templates/node/package-source'
import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const entry: TypstPackageCatalogEntry = {
  spec: '@preview/example:1.2.3',
  namespace: 'preview',
  name: 'example',
  version: '1.2.3',
  entrypoint: 'src/lib.typ',
  authors: [],
  license: 'MIT',
  description: '',
  homepage: null,
  repository: null,
  keywords: [],
  categories: [],
  disciplines: [],
  compiler: '0.15.0',
  updatedAt: null,
  template: null
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'tylina-package-source-'))
  roots.push(root)
  const packageRoot = join(root, 'preview', 'example', '1.2.3')
  await mkdir(join(packageRoot, 'src'), { recursive: true })
  await writeFile(join(packageRoot, 'typst.toml'), [
    '[package]',
    'name = "example"',
    'version = "1.2.3"',
    'entrypoint = "src/lib.typ"'
  ].join('\n'))
  await writeFile(join(packageRoot, 'README.md'), '# Exact package\n')
  await writeFile(join(packageRoot, 'src/lib.typ'), '#let answer = 42\n')
  return { root, packageRoot }
}

describe('Tinymist package source inspection', () => {
  test('resolves the exact cache root after asking Tinymist for package docs', async () => {
    const { root } = await fixture()
    const executeTinymistCommand = vi.fn(async (command: string, args: unknown[]) => {
      expect(command).toBe('tinymist.getResources')
      return args[0] === '/dir/package' ? [root] : '# Generated docs'
    })
    const inspect = createTinymistPackageInspector({
      executeTinymistCommand,
      loadCatalog: async () => [entry]
    })

    await expect(inspect({
      spec: entry.spec,
      include: ['documentation', 'manifest', 'entrypoint', 'files', 'source'],
      path: 'src/lib.typ'
    })).resolves.toMatchObject({
      available: true,
      package: { spec: entry.spec },
      documentation: { path: 'README.md', content: '# Exact package\n' },
      entrypoint: { path: 'src/lib.typ' },
      source: { path: 'src/lib.typ' },
      files: {
        paths: ['README.md', 'src/lib.typ', 'typst.toml'],
        truncated: false
      }
    })
    expect(executeTinymistCommand.mock.calls[0]).toEqual([
      'tinymist.getResources',
      ['/package/docs', {
        path: '',
        namespace: 'preview',
        name: 'example',
        version: '1.2.3'
      }],
      undefined
    ])
  })

  test('rejects symlinked package entries instead of reading outside the cache root', async () => {
    const { root, packageRoot } = await fixture()
    const outside = join(root, 'outside.typ')
    await writeFile(outside, 'secret')
    await symlink(outside, join(packageRoot, 'src/link.typ'))
    const inspect = createTinymistPackageInspector({
      executeTinymistCommand: async (_command, args) =>
        args[0] === '/dir/package' ? [root] : '# Docs',
      loadCatalog: async () => [entry]
    })

    await expect(inspect({
      spec: entry.spec,
      include: ['source'],
      path: 'src/link.typ'
    })).rejects.toThrow(/regular file/u)
    await expect(inspect({
      spec: entry.spec,
      include: ['files']
    })).rejects.toThrow(/symbolic link/u)
  })

  test('forwards cancellation to Tinymist before scanning a package root', async () => {
    const controller = new AbortController()
    let reportStarted = (): void => undefined
    const started = new Promise<void>((resolve) => {
      reportStarted = resolve
    })
    const executeTinymistCommand = vi.fn((
      _command: string,
      _args: unknown[],
      signal?: AbortSignal
    ) => new Promise<unknown>((_resolve, reject) => {
      reportStarted()
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
    const inspect = createTinymistPackageInspector({
      executeTinymistCommand,
      loadCatalog: async () => [entry]
    })

    const pending = inspect({ spec: entry.spec, include: ['files'] }, controller.signal)
    await started
    controller.abort(new Error('inspection cancelled'))
    await expect(pending).rejects.toThrow('inspection cancelled')
    expect(executeTinymistCommand).toHaveBeenCalledTimes(1)
    expect(executeTinymistCommand.mock.calls[0]?.[2]).toBe(controller.signal)
  })
})
