import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createBundledScenarioInitializer,
  createBundledScenarioResolver,
  loadBundledScenarioCatalog
} from '../../../src/main/template-gallery/bundled-scenarios'
import {
  createTemplateWorkspaceMaterializer
} from '../../../src/main/template-gallery/materializer'

const desktopRootPath = fileURLToPath(new URL('../../../', import.meta.url))
const skillsRootPath = join(desktopRootPath, 'resources', 'skills')

describe('bundled scenario templates', () => {
  test('loads the pinned CV, poster, and social-cover catalogs from trusted resources', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath })

    expect(catalog).toHaveLength(23)
    expect(new Set(catalog.map((template) => template.source))).toEqual(
      new Set(['tylina-scenarios'])
    )
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/cv/basic-resume@1709e90',
      categories: expect.arrayContaining(['cv', 'resume', 'professional-resume']),
      template: {
        path: 'cv/basic-resume',
        entrypoint: 'demo.typ'
      }
    }))
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/poster/peace-of-posters-three-column@1709e90',
      categories: expect.arrayContaining(['poster', 'a0', 'landscape']),
      template: {
        path: 'poster/peace-of-posters',
        entrypoint: 'demo-three-column.typ'
      }
    }))
    expect(catalog).toContainEqual(expect.objectContaining({
      spec: 'tylina:scenario/social-cover/guizang-field-journal@1709e90',
      categories: expect.arrayContaining(['social-cover', 'portrait-cover']),
      template: {
        path: 'social-cover/guizang-field-journal',
        entrypoint: 'demo.typ'
      }
    }))
  })

  test('copies the complete trusted leaf and ignores renderer-supplied paths', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath })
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

  test('materializes a conflicting scenario under templates without changing existing source', async () => {
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath })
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
    const catalog = await loadBundledScenarioCatalog({ skillsRootPath })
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
