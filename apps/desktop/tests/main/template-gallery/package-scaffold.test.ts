import {
  mkdtemp,
  readFile,
  realpath,
  symlink,
  writeFile
} from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test, vi } from 'vitest'

import {
  createTinymistTemplatePackageInitializer,
  createTinymistTemplatePackageResolver,
  normalizePortableRelativePath
} from '../../../src/main/template-gallery/package-scaffold'
import type { TemplateCatalogPackage } from '../../../src/shared/template-gallery'

const templatePackage: TemplateCatalogPackage = {
  source: 'typst-universe',
  spec: '@preview/example-slides:1.2.0',
  namespace: 'preview',
  name: 'example-slides',
  version: '1.2.0',
  authors: [],
  license: 'MIT',
  description: 'Example slides',
  repository: '',
  keywords: [],
  categories: ['presentation'],
  disciplines: [],
  updatedAt: null,
  template: {
    path: 'template',
    entrypoint: 'slides/main.typ'
  },
  thumbnailUrl: null
}

describe('Tinymist template package scaffold', () => {
  test('copies a resolved package with native host paths without invoking the broken init command', async () => {
    const tempPath = await mkdtemp(join(tmpdir(), 'tylina-template-package-'))
    const packageRoot = join(tempPath, 'package root')
    const sourcePath = join(
      packageRoot,
      'preview',
      'example-slides',
      '1.2.0',
      'template'
    )
    const targetPath = join(tempPath, 'drafts', 'new draft')
    await writeFixtureFile(join(sourcePath, 'slides', 'main.typ'), '= Slides\n')
    await writeFixtureFile(join(sourcePath, 'theme.typ'), '#let theme = (:)\n')
    await writeFixtureFile(join(sourcePath, 'assets', 'logo.svg'), '<svg />')

    const executeTinymistCommand = vi.fn(async (command: string) => {
      if (command === 'tinymist.doGetTemplateEntry') return '= Slides\n'
      if (command === 'tinymist.getResources') return [packageRoot]
      throw new Error(`Unexpected command: ${command}`)
    })
    const initialize = createTinymistTemplatePackageInitializer({
      executeTinymistCommand
    })

    await expect(initialize(templatePackage, targetPath)).resolves.toBe('slides/main.typ')
    await expect(readFile(join(targetPath, 'slides', 'main.typ'), 'utf8'))
      .resolves.toBe('= Slides\n')
    await expect(readFile(join(targetPath, 'theme.typ'), 'utf8'))
      .resolves.toBe('#let theme = (:)\n')
    await expect(readFile(join(targetPath, 'assets', 'logo.svg'), 'utf8'))
      .resolves.toBe('<svg />')
    expect(executeTinymistCommand).toHaveBeenNthCalledWith(
      1,
      'tinymist.doGetTemplateEntry',
      ['@preview/example-slides:1.2.0']
    )
    expect(executeTinymistCommand).toHaveBeenNthCalledWith(
      2,
      'tinymist.getResources',
      ['/dir/package']
    )
    expect(executeTinymistCommand).not.toHaveBeenCalledWith(
      'tinymist.doInitTemplate',
      expect.anything()
    )
  })

  test('exposes the exact package and template roots for read-only inspection', async () => {
    const tempPath = await mkdtemp(join(tmpdir(), 'tylina-template-resolve-'))
    const packageRoot = join(tempPath, 'packages')
    const packagePath = join(
      packageRoot,
      'preview',
      'example-slides',
      '1.2.0'
    )
    const templatePath = join(packagePath, 'template')
    await writeFixtureFile(join(templatePath, 'slides', 'main.typ'), '= Slides\n')
    const executeTinymistCommand = vi.fn(async (command: string) =>
      command === 'tinymist.getResources' ? [packageRoot] : '= Slides\n'
    )

    const resolveTemplate = createTinymistTemplatePackageResolver({
      executeTinymistCommand
    })

    await expect(resolveTemplate(templatePackage)).resolves.toEqual({
      packageRootPath: await realpath(packagePath),
      templateRootPath: await realpath(templatePath),
      entryPath: 'slides/main.typ'
    })
  })

  test('rejects portable template paths that escape or use host separators', () => {
    expect(() => normalizePortableRelativePath('../main.typ', 'Entrypoint'))
      .toThrow('outside the template directory')
    expect(() => normalizePortableRelativePath('slides\\main.typ', 'Entrypoint'))
      .toThrow('portable relative path')
    expect(() => normalizePortableRelativePath('/main.typ', 'Entrypoint'))
      .toThrow('portable relative path')
  })

  test.runIf(process.platform !== 'win32')(
    'rejects symlinks instead of copying files outside the resolved package',
    async () => {
      const tempPath = await mkdtemp(join(tmpdir(), 'tylina-template-symlink-'))
      const packageRoot = join(tempPath, 'packages')
      const sourcePath = join(
        packageRoot,
        'preview',
        'example-slides',
        '1.2.0',
        'template'
      )
      await writeFixtureFile(join(sourcePath, 'slides', 'main.typ'), '= Slides\n')
      const outsidePath = join(tempPath, 'outside.txt')
      await writeFile(outsidePath, 'outside', 'utf8')
      await symlink(outsidePath, join(sourcePath, 'outside-link'))
      const initialize = createTinymistTemplatePackageInitializer({
        executeTinymistCommand: async (command) =>
          command === 'tinymist.getResources' ? [packageRoot] : '= Slides\n'
      })

      await expect(initialize(templatePackage, join(tempPath, 'target')))
        .rejects.toThrow('unsupported filesystem entry')
    }
  )
})

async function writeFixtureFile(path: string, contents: string): Promise<void> {
  const { mkdir } = await import('node:fs/promises')
  const { dirname } = await import('node:path')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, contents, 'utf8')
}
