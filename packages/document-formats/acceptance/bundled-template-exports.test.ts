import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, posix, resolve } from 'node:path'

import { createWorkspaceState, type PresentationExportModel } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { DOMParser } from '@xmldom/xmldom'
import { strFromU8, unzipSync, type Unzipped } from 'fflate'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { createEditablePptx } from '../src/presentation/node'

const repoRootPath = resolve(import.meta.dirname, '../../..')
const skillsRootPath = resolve(repoRootPath, 'integrations/tylina-skill/skills')
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(
  repoRootPath,
  `target/release/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
)

interface BundledTemplateFixture {
  id: string
  rootPath: string
  entrypoint: string
}

const fixtures = await loadBundledTemplateFixtures()
let client: ReturnType<typeof createTinymistSidecarClient>

beforeAll(() => {
  client = createTinymistSidecarClient({
    command: sidecarCommand,
    args: ['--serve'],
    cwd: repoRootPath
  })
})

afterAll(() => client.dispose())

describe.sequential('bundled template editable PPTX acceptance', () => {
  test('discovers the complete catalog-driven template corpus', () => {
    expect(fixtures).toHaveLength(210)
    expect(new Set(fixtures.map(({ id }) => id)).size).toBe(fixtures.length)
  })

  test.each(fixtures)('$id satisfies the editable PPTX page-size and package contract', async (fixture) => {
    const mainFilePath = join(fixture.rootPath, fixture.entrypoint)
    const source = await readFile(mainFilePath, 'utf8')
    const workspace = createWorkspaceState({
      rootPath: fixture.rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath],
      files: { [mainFilePath]: source }
    })
    const model = await client.compilePresentationModel({ workspace })
    expect(model.pages.length).toBeGreaterThan(0)

    if (!hasUniformPageSize(model)) {
      await expect(createEditablePptx({ title: fixture.id, model }))
        .rejects.toThrow('every slide to have the same page size')
      return
    }

    const artifact = await createEditablePptx({ title: fixture.id, model })
    const files = unzipSync(artifact.bytes)
    assertCoherentPptx(model, files)
    await writeArtifact(fixture.id, artifact.bytes)
  }, 180_000)
})

function hasUniformPageSize(model: PresentationExportModel): boolean {
  const first = model.pages[0]
  if (!first) return true
  return model.pages.every((page) =>
    Math.abs(page.width - first.width) <= 0.001 &&
    Math.abs(page.height - first.height) <= 0.001)
}

async function loadBundledTemplateFixtures(): Promise<BundledTemplateFixture[]> {
  const themesRoot = join(skillsRootPath, '_shared', 'slides', 'themes')
  const themeTiers = [
    'builtin',
    'custom-canvas',
    'custom-plain',
    'custom-rich',
    'universe'
  ]
  const themes = (await Promise.all(themeTiers.map(async (tier) => {
    const index = await readJson(join(themesRoot, tier, 'index.json'))
    return requireArray(index.themes, `${tier} theme index`).map((value) => {
      const entry = requireRecord(value, `${tier} theme`)
      const name = requirePortableSegment(entry.name, `${tier} theme name`)
      return {
        id: `theme/${tier}/${name}`,
        rootPath: join(themesRoot, tier, name),
        entrypoint: 'demo.typ'
      }
    })
  }))).flat()

  const scenariosRoot = join(skillsRootPath, '_shared', 'scenarios')
  const scenarioCatalog = await readJson(join(scenariosRoot, 'index.json'))
  const scenarios = (await Promise.all(requireArray(
    scenarioCatalog.scenarios,
    'scenario catalog'
  ).map(async (value) => {
    const definition = requireRecord(value, 'scenario definition')
    const scenario = requirePortableSegment(definition.id, 'scenario id')
    const indexPath = requirePortablePath(definition.index, `${scenario} index`)
    const index = await readJson(join(scenariosRoot, ...indexPath.split('/')))
    return requireArray(index.entries, `${scenario} entries`).map((entryValue) => {
      const entry = requireRecord(entryValue, `${scenario} entry`)
      const id = requirePortableSegment(entry.id, `${scenario} entry id`)
      const entrypoint = requirePortablePath(entry.entry, `${scenario}/${id} entrypoint`)
      return {
        id: `scenario/${scenario}/${id}`,
        rootPath: join(scenariosRoot, scenario, posix.dirname(entrypoint)),
        entrypoint: posix.basename(entrypoint)
      }
    })
  }))).flat()

  return [...themes, ...scenarios].sort((left, right) => left.id.localeCompare(right.id, 'en'))
}

function assertCoherentPptx(model: PresentationExportModel, files: Unzipped): void {
  const paths = new Set(Object.keys(files))
  const slides = [...paths].filter((path) => /^ppt\/slides\/slide\d+\.xml$/u.test(path))
  expect(slides).toHaveLength(model.pages.length)
  expect(paths.has('[Content_Types].xml')).toBe(true)
  expect(paths.has('_rels/.rels')).toBe(true)
  expect(paths.has('ppt/presentation.xml')).toBe(true)

  for (const [path, bytes] of Object.entries(files)) {
    if (!path.endsWith('.xml') && !path.endsWith('.rels')) continue
    const xml = strFromU8(bytes)
    const errors: string[] = []
    const document = new DOMParser({
      onError: (level, message) => {
        if (level === 'error' || level === 'fatalError') errors.push(message)
      }
    }).parseFromString(xml, 'application/xml')
    expect(errors, `Invalid XML in ${path}`).toEqual([])
    if (!path.endsWith('.rels')) continue
    const ids = new Set<string>()
    for (const relationship of Array.from(document.getElementsByTagName('Relationship'))) {
      const id = relationship.getAttribute('Id') ?? ''
      expect(id, `Missing relationship id in ${path}`).not.toBe('')
      expect(ids.has(id), `Duplicate relationship id ${id} in ${path}`).toBe(false)
      ids.add(id)
      if (relationship.getAttribute('TargetMode') === 'External') continue
      const target = relationship.getAttribute('Target') ?? ''
      const resolved = resolveRelationshipTarget(path, target)
      expect(paths.has(resolved), `Missing relationship target ${resolved} from ${path}`).toBe(true)
    }
  }
}

function resolveRelationshipTarget(relationshipPath: string, target: string): string {
  const sourcePart = relationshipPath === '_rels/.rels'
    ? ''
    : relationshipPath.replace(/(^|\/)_rels\/([^/]+)\.rels$/u, '$1$2')
  const resolved = posix.normalize(posix.join(posix.dirname(sourcePart), target))
  expect(resolved === '..' || resolved.startsWith('../'), `Escaping relationship target: ${target}`)
    .toBe(false)
  return resolved.replace(/^\//u, '')
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return requireRecord(JSON.parse(await readFile(path, 'utf8')) as unknown, path)
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid ${label}`)
  }
  return value as Record<string, unknown>
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`Invalid ${label}`)
  return value
}

function requirePortableSegment(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]*$/u.test(value)) {
    throw new Error(`Invalid ${label}`)
  }
  return value
}

function requirePortablePath(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.startsWith('/') || value.split('/').some((part) =>
    !part || part === '.' || part === '..' || part.includes('\\'))) {
    throw new Error(`Invalid ${label}`)
  }
  return value
}

async function writeArtifact(name: string, bytes: Uint8Array): Promise<void> {
  const output = process.env.TYLINA_TEMPLATE_PPTX_OUTPUT
  if (!output) return
  const path = resolve(output, `${name.replaceAll('/', '--')}.pptx`)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, bytes)
}
