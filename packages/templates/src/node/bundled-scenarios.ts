import { lstat, readFile, realpath } from 'node:fs/promises'
import { join, posix } from 'node:path'

import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import {
  copyTemplateDirectory,
  isPathContained,
  normalizePortableRelativePath
} from '@tylina/templates/node/directory-scaffold'
import type { ResolveTemplatePackage } from './types'
import type { InitializeTemplatePackage } from './types'
import {
  asArray,
  asFiniteNumber,
  asString,
  asStringArray,
  isRecord
} from '@tylina/templates/value-normalization'

const MAX_SCENARIO_INDEX_BYTES = 1024 * 1024
const BUNDLED_SCENARIO_REPOSITORY = 'https://github.com/touying-typ/seaslides'
const BUNDLED_SCENARIO_IDS = [
  'academic',
  'cv',
  'education',
  'longform',
  'poster',
  'social-cover',
  'tables',
  'theorem-proof'
] as const

type BundledScenarioId = (typeof BUNDLED_SCENARIO_IDS)[number]

interface BundledScenarioDefinition {
  id: BundledScenarioId
  indexPath: string
  readmePath: string
  version: string
  authors: string[]
  repository: string
}

export type LoadBundledScenarioCatalog = () => Promise<TemplateCatalogPackage[]>

export function resolveBundledScenarioPreviewRootPath({
  isPackaged,
  appPath
}: {
  isPackaged: boolean
  appPath: string
}): string {
  return isPackaged
    ? join(appPath, 'out', 'renderer', 'template-previews', 'scenarios')
    : join(appPath, '..', '..', 'integrations', 'tylina-skill', 'resources', 'template-previews', 'scenarios')
}

export function createBundledScenarioCatalogLoader({
  skillsRootPath,
  previewRootPath
}: {
  skillsRootPath: string
  previewRootPath?: string
}): LoadBundledScenarioCatalog {
  let pending: Promise<TemplateCatalogPackage[]> | null = null
  return () => {
    pending ??= loadBundledScenarioCatalog({ skillsRootPath, previewRootPath })
    return pending
  }
}

export async function loadBundledScenarioCatalog({
  skillsRootPath,
  previewRootPath
}: {
  skillsRootPath: string
  previewRootPath?: string
}): Promise<TemplateCatalogPackage[]> {
  const skillsPath = await realpath(skillsRootPath)
  const scenariosPath = await resolveTrustedDirectory(
    skillsPath,
    join(skillsPath, '_shared', 'scenarios'),
    'Bundled scenario templates'
  )
  const revision = await readUpstreamRevision(join(scenariosPath, 'UPSTREAM.json'))
  const version = revision.slice(0, 7)
  const definitions = await readScenarioDefinitions(
    scenariosPath,
    join(scenariosPath, 'index.json'),
    version
  )
  const catalogs = await Promise.all(definitions.map(async (definition) => {
    const scenarioPath = await resolveTrustedDirectory(
      scenariosPath,
      join(scenariosPath, definition.id),
      `Bundled ${definition.id} templates`
    )
    const index = await readJsonRecord(
      join(scenariosPath, ...definition.indexPath.split(posix.sep)),
      `Bundled ${definition.id} template index`
    )
    if (asString(index.scenario) !== definition.id) {
      throw new Error(`Bundled scenario index does not describe ${definition.id}`)
    }
    return Promise.all(asArray(index.entries).map((entry) => createCatalogEntry({
      scenario: definition.id,
      definition,
      value: entry,
      scenarioPath,
      previewRootPath
    })))
  }))

  return catalogs.flat().sort((left, right) =>
    left.name.localeCompare(right.name, 'en') || left.spec.localeCompare(right.spec, 'en')
  )
}

export function createBundledScenarioInitializer({
  skillsRootPath,
  loadCatalog
}: {
  skillsRootPath: string
  loadCatalog: LoadBundledScenarioCatalog
}): InitializeTemplatePackage {
  const resolveTemplate = createBundledScenarioResolver({
    skillsRootPath,
    loadCatalog
  })
  return async (template, targetDirPath) => {
    const resolved = await resolveTemplate(template)
    return copyTemplateDirectory({
      sourceRootPath: resolved.packageRootPath,
      sourceDirPath: resolved.templateRootPath,
      targetDirPath,
      entryPath: resolved.entryPath
    })
  }
}

export function createBundledScenarioResolver({
  skillsRootPath,
  loadCatalog,
  previewRootPath
}: {
  skillsRootPath: string
  loadCatalog: LoadBundledScenarioCatalog
  previewRootPath?: string
}): ResolveTemplatePackage {
  return async (template) => {
    const trustedTemplate = (await loadCatalog()).find((candidate) =>
      candidate.source === 'tylina-scenarios' && candidate.spec === template.spec
    )
    if (!trustedTemplate) {
      throw new Error(`Unknown bundled scenario template: ${template.spec}`)
    }

    const scenariosPath = await realpath(
      join(skillsRootPath, '_shared', 'scenarios')
    )
    const templatePath = normalizePortableRelativePath(
      trustedTemplate.template.path,
      'Bundled scenario template path'
    )
    const templateRootPath = await resolveTrustedDirectory(
      scenariosPath,
      join(scenariosPath, ...templatePath.split(posix.sep)),
      'Bundled scenario template'
    )
    const entryPath = normalizePortableRelativePath(
      trustedTemplate.template.entrypoint,
      'Bundled scenario entrypoint'
    )
    await requireRegularFile(
      templateRootPath,
      join(templateRootPath, ...entryPath.split(posix.sep)),
      'Bundled scenario entrypoint'
    )
    const thumbnailPath = previewRootPath
      ? resolveScenarioThumbnailPath(trustedTemplate, previewRootPath)
      : null
    return {
      packageRootPath: templateRootPath,
      templateRootPath,
      entryPath,
      ...(thumbnailPath && await isRegularFile(thumbnailPath)
        ? { thumbnailPath }
        : {})
    }
  }
}

async function readScenarioDefinitions(
  scenariosPath: string,
  indexPath: string,
  defaultVersion: string
): Promise<BundledScenarioDefinition[]> {
  const index = await readJsonRecord(indexPath, 'Bundled scenario catalog')
  if (asString(index.catalog) !== 'scenario-templates') {
    throw new Error('Bundled scenario catalog has an unsupported catalog id')
  }
  const definitions = asArray(index.scenarios).map((value) => {
    if (!isRecord(value)) return null
    const id = normalizeScenarioId(asString(value.id))
    const indexRelativePath = asString(value.index)
    const readmeRelativePath = asString(value.readme)
    if (!id || !indexRelativePath || !readmeRelativePath) return null
    const normalizedIndexPath = normalizePortableRelativePath(
      indexRelativePath,
      `Bundled ${id} index path`
    )
    const normalizedReadmePath = normalizePortableRelativePath(
      readmeRelativePath,
      `Bundled ${id} README path`
    )
    const expectedPrefix = `${id}/`
    if (
      !normalizedIndexPath.startsWith(expectedPrefix) ||
      !normalizedReadmePath.startsWith(expectedPrefix)
    ) {
      throw new Error(`Bundled ${id} metadata is outside its scenario directory`)
    }
    return {
      id,
      indexPath: normalizedIndexPath,
      readmePath: normalizedReadmePath,
      version: asString(value.version) ?? defaultVersion,
      authors: asStringArray(value.authors).length > 0
        ? asStringArray(value.authors)
        : ['SeaSlides contributors'],
      repository: asString(value.repository) ?? BUNDLED_SCENARIO_REPOSITORY
    }
  }).filter((value): value is BundledScenarioDefinition => Boolean(value))

  for (const id of BUNDLED_SCENARIO_IDS) {
    if (!definitions.some((definition) => definition.id === id)) {
      throw new Error(`Bundled scenario catalog is missing ${id}`)
    }
  }
  if (new Set(definitions.map((definition) => definition.id)).size !== definitions.length) {
    throw new Error('Bundled scenario catalog contains duplicate scenario ids')
  }
  for (const definition of definitions) {
    await Promise.all([
      requireRegularFile(
        scenariosPath,
        join(scenariosPath, ...definition.indexPath.split(posix.sep)),
        `Bundled ${definition.id} index`
      ),
      requireRegularFile(
        scenariosPath,
        join(scenariosPath, ...definition.readmePath.split(posix.sep)),
        `Bundled ${definition.id} README`
      )
    ])
  }
  return definitions
}

async function createCatalogEntry({
  scenario,
  definition,
  value,
  scenarioPath,
  previewRootPath
}: {
  scenario: BundledScenarioId
  definition: BundledScenarioDefinition
  value: unknown
  scenarioPath: string
  previewRootPath?: string
}): Promise<TemplateCatalogPackage> {
  if (!isRecord(value)) {
    throw new Error(`Invalid bundled ${scenario} template entry`)
  }
  const id = asString(value.id)
  const rawEntryPath = asString(value.entry)
  if (!id || !isPortableCatalogId(id) || !rawEntryPath) {
    throw new Error(`Bundled ${scenario} template is missing id or entry`)
  }
  const entryPath = normalizePortableRelativePath(
    rawEntryPath,
    `Bundled ${scenario} entrypoint`
  )
  const templateDirectory = posix.dirname(entryPath)
  if (templateDirectory === '.') {
    throw new Error(`Bundled ${scenario} template entry must be in a leaf directory`)
  }
  const templateRootPath = await resolveTrustedDirectory(
    scenarioPath,
    join(scenarioPath, ...templateDirectory.split(posix.sep)),
    `Bundled ${scenario} template`
  )
  const templateEntrypoint = posix.basename(entryPath)
  await requireRegularFile(
    templateRootPath,
    join(templateRootPath, templateEntrypoint),
    `Bundled ${scenario} entrypoint`
  )
  const metadata = createScenarioMetadata(scenario, value)
  const thumbnailUrl = previewRootPath && await isRegularFile(join(previewRootPath, scenario, `${id}.png`))
    ? `./template-previews/scenarios/${scenario}/${encodeURIComponent(id)}.png`
    : null

  return {
    source: 'tylina-scenarios',
    spec: `tylina:scenario/${scenario}/${id}@${definition.version}`,
    namespace: 'tylina',
    name: formatDisplayName(id),
    version: definition.version,
    authors: definition.authors,
    license: asString(value.license) ?? '',
    description: metadata.description,
    repository: definition.repository,
    keywords: [id, scenario, ...metadata.keywords],
    categories: [scenario],
    disciplines: metadata.disciplines,
    updatedAt: null,
    template: {
      path: `${scenario}/${templateDirectory}`,
      entrypoint: templateEntrypoint
    },
    thumbnailUrl
  }
}

function createScenarioMetadata(
  scenario: BundledScenarioId,
  value: Record<string, unknown>
): {
  description: string
  keywords: string[]
  disciplines: string[]
} {
  const description = asString(value.description)
  if (description) {
    return {
      description,
      keywords: asStringArray(value.keywords),
      disciplines: asStringArray(value.disciplines)
    }
  }
  switch (scenario) {
    case 'academic':
      return {
        description: 'Academic paper workspace',
        keywords: ['paper', 'research'],
        disciplines: ['academic']
      }
    case 'cv': {
      const bestFor = asStringArray(value.best_for)
      const packageName = asString(value.package) ?? asString(value.template)
      return {
        description: bestFor.join(' · '),
        keywords: [
          'resume',
          ...bestFor,
          ...optionalString(packageName),
          ...asStringArray(value.required_fonts)
        ],
        disciplines: []
      }
    }
    case 'poster': {
      const paper = asString(value.paper)
      const orientation = asString(value.orientation)
      const packageName = asString(value.package)
      return {
        description: [paper, orientation, 'research poster'].filter(Boolean).join(' · '),
        keywords: [...optionalString(packageName), ...optionalString(paper), ...optionalString(orientation)],
        disciplines: ['academic']
      }
    }
    case 'social-cover': {
      const style = asString(value.style)
      const roles = asArray(value.canvases).flatMap((canvas) => {
        if (!isRecord(canvas)) return []
        return optionalString(asString(canvas.role))
      })
      const pages = asFiniteNumber(value.pages)
      return {
        description: [style, pages === null ? null : `${pages} page${pages === 1 ? '' : 's'}`]
          .filter(Boolean)
          .join(' · '),
        keywords: [...optionalString(style), ...roles],
        disciplines: ['design']
      }
    }
    case 'tables':
      return {
        description: 'Semantic data-table workspace',
        keywords: ['table', 'data'],
        disciplines: []
      }
    case 'education':
      return {
        description: 'Education workspace',
        keywords: ['education'],
        disciplines: ['education']
      }
    case 'longform':
      return {
        description: 'Long-form workspace',
        keywords: ['longform'],
        disciplines: []
      }
    case 'theorem-proof':
      return {
        description: 'Theorem and proof workspace',
        keywords: ['theorem', 'proof'],
        disciplines: ['mathematics']
      }
  }
}

async function isRegularFile(path: string): Promise<boolean> {
  try {
    const metadata = await lstat(path)
    return metadata.isFile() && !metadata.isSymbolicLink()
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      return false
    }
    throw error
  }
}

async function readUpstreamRevision(path: string): Promise<string> {
  const value = await readJsonRecord(path, 'Bundled scenario provenance')
  const revision = asString(value.revision)
  if (!revision || revision.length < 7) {
    throw new Error('Bundled scenario provenance has no usable revision')
  }
  return revision
}

async function readJsonRecord(path: string, label: string): Promise<Record<string, unknown>> {
  const metadata = await lstat(path)
  if (
    !metadata.isFile() ||
    metadata.isSymbolicLink() ||
    metadata.size > MAX_SCENARIO_INDEX_BYTES
  ) {
    throw new Error(`${label} is not a bounded regular file`)
  }
  const value: unknown = JSON.parse(await readFile(path, 'utf8'))
  if (!isRecord(value)) {
    throw new Error(`${label} is not an object`)
  }
  return value
}

async function resolveTrustedDirectory(
  rootPath: string,
  path: string,
  label: string
): Promise<string> {
  const [resolvedPath, metadata] = await Promise.all([realpath(path), lstat(path)])
  if (
    !metadata.isDirectory() ||
    metadata.isSymbolicLink() ||
    !isPathContained(rootPath, resolvedPath)
  ) {
    throw new Error(`${label} is outside its trusted resource root`)
  }
  return resolvedPath
}

async function requireRegularFile(
  rootPath: string,
  path: string,
  label: string
): Promise<void> {
  const [resolvedPath, metadata] = await Promise.all([realpath(path), lstat(path)])
  if (
    !metadata.isFile() ||
    metadata.isSymbolicLink() ||
    !isPathContained(rootPath, resolvedPath)
  ) {
    throw new Error(`${label} is outside its trusted resource root`)
  }
}

function normalizeScenarioId(value: string | null): BundledScenarioId | null {
  return BUNDLED_SCENARIO_IDS.find((id) => id === value) ?? null
}

function optionalString(value: string | null): string[] {
  return value ? [value] : []
}

function formatDisplayName(value: string): string {
  return value.split('-').map((part) =>
    part.length > 0 ? `${part[0].toUpperCase()}${part.slice(1)}` : part
  ).join(' ')
}

function isPortableCatalogId(value: string): boolean {
  return value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\\') &&
    !value.includes('@')
}

function resolveScenarioThumbnailPath(
  template: TemplateCatalogPackage,
  previewRootPath: string
): string | null {
  const scenario = normalizeScenarioId(template.categories[0] ?? null)
  if (!scenario || !template.thumbnailUrl) return null
  const thumbnailUrl = new URL(template.thumbnailUrl, 'https://tylina.invalid/')
  const fileName = decodeURIComponent(posix.basename(thumbnailUrl.pathname))
  if (!fileName.endsWith('.png')) return null
  const id = fileName.slice(0, -'.png'.length)
  return isPortableCatalogId(id)
    ? join(previewRootPath, scenario, fileName)
    : null
}
