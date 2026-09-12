import {
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createTemplateWorkspaceMaterializer
} from '../../../src/main/template-gallery/materializer'
import {
  createBundledSlideThemeResolver,
  loadBundledSlideThemeCatalog
} from '@tylina/templates/node/bundled-slides'
import type {
  ResolvedTemplatePackage
} from '@tylina/templates/node/package-scaffold'
import type {
  TemplateCatalogPackage
} from '@tylina/editor-host/template-gallery'

const amberGlass: TemplateCatalogPackage = {
  source: 'tylina-slides',
  spec: 'tylina:slides/rich/amber-glass@4.0',
  namespace: 'tylina',
  name: 'Amber Glass',
  version: '4.0',
  authors: ['SeaSlides'],
  license: 'MIT',
  description: 'A warm glass slide theme.',
  repository: 'https://github.com/touying-typ/seaslides',
  keywords: ['slides'],
  categories: ['presentation', 'rich'],
  disciplines: [],
  updatedAt: null,
  template: {
    path: 'custom-rich/amber-glass',
    entrypoint: 'demo.typ'
  },
  thumbnailUrl: null
}

const cleanPaper: TemplateCatalogPackage = {
  ...amberGlass,
  source: 'typst-universe',
  spec: '@preview/clean-paper:1.0.0',
  namespace: 'preview',
  name: 'clean-paper',
  version: '1.0.0',
  template: {
    path: 'template',
    entrypoint: 'main.typ'
  }
}

describe('template workspace materializer', () => {
  test('materializes the real packaged Amber Glass theme beside an existing main', async () => {
    const desktopRootPath = fileURLToPath(new URL('../../../', import.meta.url))
    const skillsRootPath = join(
      desktopRootPath,
      '..',
      '..',
      'integrations',
      'tylina-skill',
      'skills'
    )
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
    const catalog = await loadBundledSlideThemeCatalog({
      skillsRootPath,
      previewRootPath
    })
    const template = catalog.find((candidate) =>
      candidate.spec === amberGlass.spec
    )
    expect(template).toBeDefined()

    const root = await mkdtemp(join(tmpdir(), 'tylina-real-template-'))
    const workspaceRoot = join(root, 'workspace')
    await mkdir(workspaceRoot)
    await writeFile(join(workspaceRoot, 'main.typ'), '', 'utf8')
    const loadCatalog = async () => catalog
    const materializer = createTemplateWorkspaceMaterializer({
      loadCatalog,
      resolveTemplate: createBundledSlideThemeResolver({
        skillsRootPath,
        loadCatalog,
        previewRootPath
      })
    })

    const result = await materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: workspaceRoot
    })

    expect(result).toMatchObject({
      available: true,
      destination: '.',
      entrypoint: 'demo.typ',
      relocated: false,
      createdFiles: [
        'demo.typ',
        'template.typ',
        'theme_design_spec.md',
        'theme.md'
      ]
    })
    await expect(readFile(join(workspaceRoot, 'theme.md'), 'utf8'))
      .resolves.toContain('# Amber Glass')
    await expect(readFile(join(workspaceRoot, 'main.typ'), 'utf8'))
      .resolves.toBe('')
  })

  test('materializes a conflict-free bundled theme at the workspace root', async () => {
    const fixture = await createFixture()

    const result = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot
    })

    expect(result).toMatchObject({
      available: true,
      destination: '.',
      entrypoint: 'demo.typ',
      relocated: false,
      createdFiles: ['demo.typ', 'template.typ', 'theme.md'],
      unchangedFiles: []
    })
    await expect(readFile(join(fixture.workspaceRoot, 'demo.typ'), 'utf8'))
      .resolves.toBe('= Amber Glass\n')
    await expect(readFile(join(fixture.workspaceRoot, 'template.typ'), 'utf8'))
      .resolves.toBe('#let title-slide(body) = body\n')
  })

  test('does not overwrite an empty editor-owned file and relocates the whole template', async () => {
    const fixture = await createFixture()
    await writeFile(join(fixture.workspaceRoot, 'demo.typ'), '', 'utf8')

    const result = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot
    })

    expect(result).toMatchObject({
      available: true,
      destination: 'themes/amber-glass',
      entrypoint: 'themes/amber-glass/demo.typ',
      relocated: true,
      avoidedConflicts: ['demo.typ']
    })
    await expect(readFile(join(fixture.workspaceRoot, 'demo.typ'), 'utf8'))
      .resolves.toBe('')
  })

  test('keeps different workspace files and automatically relocates a conflicting template', async () => {
    const fixture = await createFixture()
    await writeFile(join(fixture.workspaceRoot, 'demo.typ'), '= Existing deck\n', 'utf8')

    const result = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot
    })

    expect(result).toMatchObject({
      available: true,
      destination: 'themes/amber-glass',
      entrypoint: 'themes/amber-glass/demo.typ',
      relocated: true,
      avoidedConflicts: ['demo.typ']
    })
    await expect(readFile(join(fixture.workspaceRoot, 'demo.typ'), 'utf8'))
      .resolves.toBe('= Existing deck\n')
    await expect(readFile(
      join(fixture.workspaceRoot, 'themes', 'amber-glass', 'template.typ'),
      'utf8'
    )).resolves.toBe('#let title-slide(body) = body\n')
  })

  test('uses the Universe package slug instead of a generic template directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tylina-universe-materializer-'))
    const workspaceRoot = join(root, 'workspace')
    const packageRoot = join(root, 'package')
    const templateRoot = join(packageRoot, 'template')
    await mkdir(workspaceRoot, { recursive: true })
    await mkdir(templateRoot, { recursive: true })
    await writeFile(join(workspaceRoot, 'main.typ'), '= Existing\n', 'utf8')
    await writeFile(join(templateRoot, 'main.typ'), '#import "style.typ"\n', 'utf8')
    await writeFile(join(templateRoot, 'style.typ'), '#set text(11pt)\n', 'utf8')

    const result = await createTemplateWorkspaceMaterializer({
      loadCatalog: async () => [cleanPaper],
      resolveTemplate: async () => ({
        packageRootPath: packageRoot,
        templateRootPath: templateRoot,
        entryPath: 'main.typ'
      })
    }).materialize({
      spec: cleanPaper.spec,
      workspaceRootPath: workspaceRoot
    })

    expect(result).toMatchObject({
      available: true,
      destination: 'templates/clean-paper',
      entrypoint: 'templates/clean-paper/main.typ',
      relocated: true,
      avoidedConflicts: ['main.typ']
    })
    await expect(readFile(
      join(workspaceRoot, 'templates', 'clean-paper', 'style.typ'),
      'utf8'
    )).resolves.toBe('#set text(11pt)\n')
  })

  test('is idempotent at an explicit destination and never overwrites different files', async () => {
    const fixture = await createFixture()
    await mkdir(join(fixture.workspaceRoot, 'themes', 'amber-glass'), { recursive: true })
    await writeFile(
      join(fixture.workspaceRoot, 'themes', 'amber-glass', 'template.typ'),
      '#let title-slide(body) = body\n',
      'utf8'
    )

    const first = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot,
      destination: 'themes/amber-glass'
    })
    expect(first).toMatchObject({
      available: true,
      unchangedFiles: ['themes/amber-glass/template.typ']
    })

    await writeFile(
      join(fixture.workspaceRoot, 'themes', 'amber-glass', 'theme.md'),
      'user theme notes\n',
      'utf8'
    )
    const second = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot,
      destination: 'themes/amber-glass'
    })
    expect(second).toEqual({
      available: false,
      spec: amberGlass.spec,
      error: 'Template conflicts with existing different workspace files.',
      conflicts: ['themes/amber-glass/theme.md']
    })
    await expect(readFile(
      join(fixture.workspaceRoot, 'themes', 'amber-glass', 'theme.md'),
      'utf8'
    )).resolves.toBe('user theme notes\n')
  })

  test('does not create a partial template when an explicit destination conflicts', async () => {
    const fixture = await createFixture()
    const destination = join(fixture.workspaceRoot, 'themes', 'amber-glass')
    await mkdir(destination, { recursive: true })
    await writeFile(join(destination, 'theme.md'), 'workspace notes\n', 'utf8')

    const result = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot,
      destination: 'themes/amber-glass'
    })

    expect(result).toMatchObject({
      available: false,
      conflicts: ['themes/amber-glass/theme.md']
    })
    await expect(lstat(join(destination, 'demo.typ'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  test('rejects a target path whose existing ancestor is a symbolic link', async () => {
    const fixture = await createFixture()
    const outside = await mkdtemp(join(tmpdir(), 'tylina-template-outside-'))
    const { symlink } = await import('node:fs/promises')
    await symlink(outside, join(fixture.workspaceRoot, 'themes'))

    const result = await fixture.materializer.materialize({
      spec: amberGlass.spec,
      workspaceRootPath: fixture.workspaceRoot,
      destination: 'themes/amber-glass'
    })

    expect(result).toMatchObject({
      available: false,
      spec: amberGlass.spec
    })
    expect(result.available ? '' : result.error).toContain('symbolic link')
    await expect(lstat(join(outside, 'amber-glass'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })
})

async function createFixture(): Promise<{
  workspaceRoot: string
  materializer: ReturnType<typeof createTemplateWorkspaceMaterializer>
}> {
  const root = await mkdtemp(join(tmpdir(), 'tylina-template-materializer-'))
  const workspaceRoot = join(root, 'workspace')
  const packageRoot = join(root, 'package')
  const templateRoot = join(packageRoot, 'custom-rich', 'amber-glass')
  await mkdir(workspaceRoot, { recursive: true })
  await mkdir(templateRoot, { recursive: true })
  await writeFile(join(templateRoot, 'demo.typ'), '= Amber Glass\n', 'utf8')
  await writeFile(
    join(templateRoot, 'template.typ'),
    '#let title-slide(body) = body\n',
    'utf8'
  )
  await writeFile(join(templateRoot, 'theme.md'), '# Amber Glass\n', 'utf8')

  const resolved: ResolvedTemplatePackage = {
    packageRootPath: packageRoot,
    templateRootPath: templateRoot,
    entryPath: 'demo.typ'
  }
  return {
    workspaceRoot,
    materializer: createTemplateWorkspaceMaterializer({
      loadCatalog: async () => [amberGlass],
      resolveTemplate: async () => resolved
    })
  }
}
