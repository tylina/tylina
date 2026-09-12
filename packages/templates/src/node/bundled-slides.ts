import { lstat, readFile, realpath } from 'node:fs/promises'
import { join, posix } from 'node:path'

import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { copyTemplateDirectory, isPathContained } from '@tylina/templates/node/directory-scaffold'
import type { InitializeTemplatePackage } from './types'
import type {
  ResolveTemplatePackage
} from './types'
import {
  asArray,
  asString,
  asStringArray,
  isRecord
} from '@tylina/templates/value-normalization'

const MAX_THEME_INDEX_BYTES = 1024 * 1024
const BUNDLED_THEME_REPOSITORY = 'https://github.com/touying-typ/seaslides'

export const BUNDLED_SLIDE_THEME_TIERS = [
  { directory: 'custom-canvas', tier: 'canvas' },
  { directory: 'custom-plain', tier: 'plain' },
  { directory: 'custom-rich', tier: 'rich' }
] as const

interface BundledThemeIndex {
  version: string
  themes: unknown[]
}

export type LoadBundledSlideThemeCatalog = () => Promise<TemplateCatalogPackage[]>

export function resolveBundledSlideThemePreviewRootPath({
  isPackaged,
  appPath
}: {
  isPackaged: boolean
  appPath: string
}): string {
  return isPackaged
    ? join(appPath, 'out', 'renderer', 'template-previews', 'slides')
    : join(appPath, '..', '..', 'integrations', 'tylina-skill', 'resources', 'template-previews', 'slides')
}

export function createBundledSlideThemeCatalogLoader({
  skillsRootPath,
  previewRootPath
}: {
  skillsRootPath: string
  previewRootPath?: string
}): LoadBundledSlideThemeCatalog {
  let pending: Promise<TemplateCatalogPackage[]> | null = null
  return () => {
    pending ??= loadBundledSlideThemeCatalog({ skillsRootPath, previewRootPath })
    return pending
  }
}

export async function loadBundledSlideThemeCatalog({
  skillsRootPath,
  previewRootPath
}: {
  skillsRootPath: string
  previewRootPath?: string
}): Promise<TemplateCatalogPackage[]> {
  const skillsPath = await realpath(skillsRootPath)
  const themesPath = await resolveTrustedDirectory(
    skillsPath,
    join(skillsPath, '_shared', 'slides', 'themes'),
    'Bundled slide themes'
  )

  const catalogs = await Promise.all(BUNDLED_SLIDE_THEME_TIERS.map(async ({
    directory,
    tier
  }) => {
    const tierPath = await resolveTrustedDirectory(
      themesPath,
      join(themesPath, directory),
      `Bundled ${tier} themes`
    )
    const index = await readThemeIndex(join(tierPath, 'index.json'))
    const entries = await Promise.all(index.themes.map((value) => createCatalogEntry({
      value,
      version: index.version,
      directory,
      tier,
      tierPath,
      previewRootPath
    })))
    return entries.filter((entry): entry is TemplateCatalogPackage => Boolean(entry))
  }))

  return catalogs.flat().sort((left, right) =>
    left.name.localeCompare(right.name, 'en') || left.spec.localeCompare(right.spec, 'en')
  )
}

export function createBundledSlideThemeInitializer({
  skillsRootPath,
  loadCatalog
}: {
  skillsRootPath: string
  loadCatalog: LoadBundledSlideThemeCatalog
}): InitializeTemplatePackage {
  const resolveTemplate = createBundledSlideThemeResolver({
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

export function createBundledSlideThemeResolver({
  skillsRootPath,
  loadCatalog,
  previewRootPath
}: {
  skillsRootPath: string
  loadCatalog: LoadBundledSlideThemeCatalog
  previewRootPath?: string
}): ResolveTemplatePackage {
  return async (template) => {
    const trustedTemplate = (await loadCatalog()).find((candidate) =>
      candidate.source === 'tylina-slides' && candidate.spec === template.spec
    )
    if (!trustedTemplate) {
      throw new Error(`Unknown bundled slide theme: ${template.spec}`)
    }

    const themesRootPath = await realpath(
      join(skillsRootPath, '_shared', 'slides', 'themes')
    )
    const relativeSegments = trustedTemplate.template.path.split(posix.sep)
    const templateRootPath = await resolveTrustedDirectory(
      themesRootPath,
      join(themesRootPath, ...relativeSegments),
      'Bundled slide theme'
    )
    const tier = trustedTemplate.categories.find((category) =>
      category === 'canvas' || category === 'plain' || category === 'rich'
    )
    const slug = trustedTemplate.template.path.split(posix.sep).at(-1)
    const thumbnailPath = previewRootPath && tier && slug
      ? join(previewRootPath, tier, `${slug}.png`)
      : null
    return {
      packageRootPath: templateRootPath,
      templateRootPath,
      entryPath: trustedTemplate.template.entrypoint,
      ...(thumbnailPath && await isRegularFile(thumbnailPath)
        ? { thumbnailPath }
        : {})
    }
  }
}

async function createCatalogEntry({
  value,
  version,
  directory,
  tier,
  tierPath,
  previewRootPath
}: {
  value: unknown
  version: string
  directory: string
  tier: string
  tierPath: string
  previewRootPath?: string
}): Promise<TemplateCatalogPackage | null> {
  if (!isRecord(value)) return null
  const slug = asString(value.name)
  if (!slug || !isPortableSegment(slug)) return null

  const themeDirPath = join(tierPath, slug)
  if (!await isUsableThemeDirectory(themeDirPath, tierPath)) return null

  const displayName = asString(value.display_name) ?? slug
  const bestFor = asString(value.best_for)
  const style = asString(value.style)
  const visualCharacter = asString(value.visual_character)
  const tags = asStringArray(value.tags)
  const thumbnailUrl = previewRootPath && await isRegularFile(join(previewRootPath, tier, `${slug}.png`))
    ? `./template-previews/slides/${tier}/${encodeURIComponent(slug)}.png`
    : null

  return {
    source: 'tylina-slides',
    spec: `tylina:slides/${tier}/${slug}@${version}`,
    namespace: 'tylina',
    name: displayName,
    version,
    authors: ['SeaSlides contributors'],
    license: '',
    description: bestFor ?? style ?? visualCharacter ?? '',
    repository: BUNDLED_THEME_REPOSITORY,
    keywords: [slug, tier, 'presentation', ...tags, ...[style, visualCharacter].filter(
      (item): item is string => Boolean(item)
    )],
    categories: [tier],
    disciplines: [],
    updatedAt: null,
    template: {
      path: `${directory}/${slug}`,
      entrypoint: 'demo.typ'
    },
    thumbnailUrl
  }
}

async function readThemeIndex(path: string): Promise<BundledThemeIndex> {
  const metadata = await lstat(path)
  if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > MAX_THEME_INDEX_BYTES) {
    throw new Error(`Invalid bundled slide theme index: ${path}`)
  }
  const value: unknown = JSON.parse(await readFile(path, 'utf8'))
  if (!isRecord(value)) {
    throw new Error(`Invalid bundled slide theme index: ${path}`)
  }
  const version = asString(value.version)
  if (!version) {
    throw new Error(`Bundled slide theme index has no version: ${path}`)
  }
  return { version, themes: asArray(value.themes) }
}

async function isUsableThemeDirectory(path: string, tierPath: string): Promise<boolean> {
  try {
    const [resolvedPath, metadata] = await Promise.all([realpath(path), lstat(path)])
    if (
      !metadata.isDirectory() ||
      metadata.isSymbolicLink() ||
      !isPathContained(tierPath, resolvedPath)
    ) {
      throw new Error(`Bundled slide theme escapes its tier: ${path}`)
    }
    return (await Promise.all([
      isRegularFile(join(resolvedPath, 'demo.typ')),
      isRegularFile(join(resolvedPath, 'template.typ')),
      isRegularFile(join(resolvedPath, 'theme.md'))
    ])).every(Boolean)
  } catch (error) {
    if (isMissingPathError(error)) return false
    throw error
  }
}

async function isRegularFile(path: string): Promise<boolean> {
  try {
    const metadata = await lstat(path)
    return metadata.isFile() && !metadata.isSymbolicLink()
  } catch (error) {
    if (isMissingPathError(error)) return false
    throw error
  }
}

function isPortableSegment(value: string): boolean {
  return value !== '.' && value !== '..' && !value.includes('/') && !value.includes('\\')
}

function assertTrustedPath(rootPath: string, candidatePath: string, label: string): void {
  if (!isPathContained(rootPath, candidatePath)) {
    throw new Error(`${label} escapes its trusted resource root`)
  }
}

async function resolveTrustedDirectory(
  rootPath: string,
  path: string,
  label: string
): Promise<string> {
  const [resolvedPath, metadata] = await Promise.all([realpath(path), lstat(path)])
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error(`${label} is not a regular directory`)
  }
  assertTrustedPath(rootPath, resolvedPath, label)
  return resolvedPath
}

function isMissingPathError(error: unknown): boolean {
  return error instanceof Error &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
}
