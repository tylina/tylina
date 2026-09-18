import {
  loadTypstPreviewPackageCatalog,
  TYPST_PREVIEW_PACKAGE_INDEX_URL
} from '@tylina/templates/package-index'
import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'
import type {
  PackageInspectionRequest,
  PackageInspectionResult,
  PackageInspectionSuccess
} from '@tylina/templates/package-inspection'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import type { ReadTylinaMcpSkillResource } from './skills'

export const DEFAULT_MCP_PACKAGE_LIMIT = 12
export const MAX_MCP_PACKAGE_LIMIT = 50
export const MAX_MCP_PACKAGE_QUERY_LENGTH = 256
export const MAX_MCP_PACKAGE_FILTER_LENGTH = 128
const PACKAGE_CATALOG_TTL_MS = 10 * 60 * 1_000
const PACKAGE_SKILL_MAP_PATH = '_shared/packages/skill-map.json'
const PACKAGE_RECIPE_INDEX_PATH = '_shared/packages/index.json'
const MAX_PACKAGE_METADATA_TEXT = 2_048
const MAX_PACKAGE_METADATA_ITEMS = 32
const MAX_PACKAGE_METADATA_ITEM_TEXT = 512

export type LoadPackageCatalog = (
  signal?: AbortSignal
) => Promise<TypstPackageCatalogEntry[]>

export interface TylinaMcpPackageListRequest {
  query?: string
  category?: string
  discipline?: string
  offset: number
  limit: number
}

export interface TylinaMcpPackageSummary extends TypstPackageCatalogEntry {
  universeUrl: string
  skillPaths: string[]
  recipePath?: string
  demoPath?: string
  metadataTruncated?: boolean
}

export interface TylinaMcpPackageInspection extends Omit<
  PackageInspectionSuccess,
  'package'
> {
  package: TylinaMcpPackageSummary
  routingAvailable: boolean
}

export type TylinaMcpPackageInspectionResult =
  | TylinaMcpPackageInspection
  | Exclude<PackageInspectionResult, PackageInspectionSuccess>

export type InspectPackage = (
  request: PackageInspectionRequest,
  signal?: AbortSignal
) => Promise<PackageInspectionResult>

export type TylinaMcpPackageListResult = {
  available: true
  source: 'typst-universe'
  sourceUrl: string
  catalogCount: number
  matchedCount: number
  offset: number
  limit: number
  returnedCount: number
  routingAvailable: boolean
  localizedSearchAvailable: boolean
  packages: TylinaMcpPackageSummary[]
} | {
  available: false
  source: 'typst-universe'
  sourceUrl: string
  error: string
}

export interface TylinaMcpPackageToolMethods {
  listPackages(
    request: TylinaMcpPackageListRequest,
    signal?: AbortSignal
  ): Promise<TylinaMcpPackageListResult>
  inspectPackage(
    request: PackageInspectionRequest,
    signal?: AbortSignal
  ): Promise<TylinaMcpPackageInspectionResult>
}

export function createTylinaMcpPackageToolMethods({
  loadPackageCatalog = (signal) => loadTypstPreviewPackageCatalog(fetch, signal),
  readSkillResource,
  inspectPackage
}: {
  loadPackageCatalog?: LoadPackageCatalog
  readSkillResource?: ReadTylinaMcpSkillResource
  inspectPackage?: InspectPackage
}): TylinaMcpPackageToolMethods {
  let catalogCache: { entries: TypstPackageCatalogEntry[]; expiresAt: number } | null = null
  let skillMapCache: PackageSkillMap | null | undefined
  let packageRecipeIndexCache: PackageRecipeIndex | null | undefined

  const loadCatalog = async (signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (catalogCache && catalogCache.expiresAt > Date.now()) return catalogCache.entries
    const entries = await loadPackageCatalog(signal)
    signal?.throwIfAborted()
    catalogCache = {
      entries,
      expiresAt: Date.now() + PACKAGE_CATALOG_TTL_MS
    }
    return entries
  }

  const loadSkillMap = async (): Promise<PackageSkillMap | null> => {
    if (skillMapCache !== undefined) return skillMapCache
    if (!readSkillResource) return null
    const resource = await readSkillResource({ path: PACKAGE_SKILL_MAP_PATH })
    if (!resource.available) return null
    skillMapCache = parsePackageSkillMap(resource.content)
    return skillMapCache
  }

  const loadPackageRecipeIndex = async (): Promise<PackageRecipeIndex | null> => {
    if (packageRecipeIndexCache !== undefined) return packageRecipeIndexCache
    if (!readSkillResource) return null
    const resource = await readSkillResource({ path: PACKAGE_RECIPE_INDEX_PATH })
    if (!resource.available) return null
    packageRecipeIndexCache = parsePackageRecipeIndex(resource.content)
    return packageRecipeIndexCache
  }

  return {
    async listPackages(request, signal) {
      try {
        const catalog = await loadCatalog(signal)
        const [skillMapResult, packageRecipeIndexResult] = await Promise.all([
          optionalEnrichment(loadSkillMap),
          optionalEnrichment(loadPackageRecipeIndex)
        ])
        const skillMap = skillMapResult.value
        const packageRecipeIndex = packageRecipeIndexResult.value
        signal?.throwIfAborted()
        const query = request.query?.trim().toLowerCase() ?? ''
        const category = request.category?.trim().toLowerCase()
        const discipline = request.discipline?.trim().toLowerCase()
        const matches = catalog
          .filter((entry) => !category || includesFolded(entry.categories, category))
          .filter((entry) => !discipline || includesFolded(entry.disciplines, discipline))
          .map((entry) => ({
            entry,
            score: packageSearchScore(
              entry,
              query,
              packageRecipeIndex?.[entry.name.toLowerCase()]?.searchTerms ?? []
            )
          }))
          .filter(({ score }) => score >= 0)
          .sort((left, right) => right.score - left.score ||
            left.entry.name.localeCompare(right.entry.name, 'en'))
        const selected = matches.slice(request.offset, request.offset + request.limit)
        const packages = selected.map(({ entry }) => boundedPackageSummary(
          entry,
          packageSkillHints(entry, skillMap, packageRecipeIndex)
        ))
        return {
          available: true,
          source: 'typst-universe',
          sourceUrl: TYPST_PREVIEW_PACKAGE_INDEX_URL,
          catalogCount: catalog.length,
          matchedCount: matches.length,
          offset: request.offset,
          limit: request.limit,
          returnedCount: packages.length,
          routingAvailable: skillMapResult.available,
          localizedSearchAvailable: packageRecipeIndexResult.available,
          packages
        }
      } catch (error) {
        signal?.throwIfAborted()
        return {
          available: false,
          source: 'typst-universe',
          sourceUrl: TYPST_PREVIEW_PACKAGE_INDEX_URL,
          error: (error instanceof Error ? error.message : String(error)).slice(0, 2_048)
        }
      }
    },

    async inspectPackage(request, signal) {
      if (!inspectPackage) {
        return {
          available: false,
          spec: request.spec,
          error: 'Tylina package inspection is unavailable'
        }
      }
      try {
        signal?.throwIfAborted()
        const [result, skillMapResult, packageRecipeIndexResult] = await Promise.all([
          inspectPackage(request, signal),
          optionalEnrichment(loadSkillMap),
          optionalEnrichment(loadPackageRecipeIndex)
        ])
        signal?.throwIfAborted()
        if (!result.available) return result
        if (result.package.spec !== request.spec) {
          throw new Error('Package inspector returned a different package version')
        }
        return {
          ...result,
          routingAvailable: skillMapResult.available,
          package: {
            ...boundedPackageSummary(
              result.package,
              packageSkillHints(
                result.package,
                skillMapResult.value,
                packageRecipeIndexResult.value
              )
            )
          }
        }
      } catch (error) {
        signal?.throwIfAborted()
        return {
          available: false,
          spec: request.spec,
          error: (error instanceof Error ? error.message : String(error)).slice(0, 2_048)
        }
      }
    }
  }
}

function packageSearchScore(
  entry: TypstPackageCatalogEntry,
  query: string,
  extraTerms: string[]
): number {
  if (!query) return 0
  const name = entry.name.toLowerCase()
  const spec = entry.spec.toLowerCase()
  if (name === query || spec === query) return 100
  if (name.startsWith(query)) return 80
  if (name.includes(query)) return 60
  const fields = [
    entry.name,
    entry.spec,
    entry.entrypoint,
    entry.description,
    entry.license,
    entry.homepage ?? '',
    entry.repository ?? '',
    ...entry.authors,
    ...entry.keywords,
    ...entry.categories,
    ...entry.disciplines,
    ...extraTerms
  ].map((value) => value.toLowerCase())
  const terms = query.split(/\s+/u).filter(Boolean)
  if (!terms.every((term) => fields.some((field) => field.includes(term)))) return -1
  return 20 + terms.filter((term) => name.includes(term)).length * 4 +
    terms.filter((term) => entry.keywords.some((keyword) =>
      keyword.toLowerCase().includes(term))).length
}

function includesFolded(values: string[], expected: string): boolean {
  return values.some((value) => value.toLowerCase() === expected)
}

function packageUniverseUrl(entry: TypstPackageCatalogEntry): string {
  const url = new URL('https://typst.app/universe/package/')
  url.pathname += encodeURIComponent(entry.name)
  return url.toString()
}

interface PackageSkillMap {
  defaultPaths: string[]
  categoryRoutes: Record<string, string[]>
  disciplineRoutes: Record<string, string[]>
  packageRoutes: Record<string, { skillPaths: string[]; recipePath?: string }>
}

interface PackageRecipeRoute {
  searchTerms: string[]
  recipePath?: string
  demoPath?: string
}

type PackageRecipeIndex = Record<string, PackageRecipeRoute>

function packageSkillHints(
  entry: TypstPackageCatalogEntry,
  map: PackageSkillMap | null,
  recipes: PackageRecipeIndex | null
): { skillPaths: string[]; recipePath?: string; demoPath?: string } {
  const name = entry.name.toLowerCase()
  const exact = map?.packageRoutes[name]
  const recipe = recipes?.[name]
  const paths = new Set(map?.defaultPaths ?? [])
  if (map) {
    if (exact) {
      for (const path of exact.skillPaths) paths.add(path)
    } else {
      for (const category of entry.categories) {
        for (const path of map.categoryRoutes[category.toLowerCase()] ?? []) paths.add(path)
      }
      for (const discipline of entry.disciplines) {
        for (const path of map.disciplineRoutes[discipline.toLowerCase()] ?? []) paths.add(path)
      }
    }
  }
  return {
    skillPaths: [...paths],
    ...(exact?.recipePath || recipe?.recipePath
      ? { recipePath: exact?.recipePath ?? recipe!.recipePath }
      : {}),
    ...(recipe?.demoPath ? { demoPath: recipe.demoPath } : {})
  }
}

function boundedPackageSummary(
  entry: TypstPackageCatalogEntry,
  hints: { skillPaths: string[]; recipePath?: string; demoPath?: string }
): TylinaMcpPackageSummary {
  let truncated = false
  const bounded = (value: string, limit = MAX_PACKAGE_METADATA_TEXT) => {
    if (value.length <= limit) return value
    truncated = true
    return value.slice(0, limit)
  }
  const optional = (value: string | null) => {
    if (value === null || value.length <= 8_192) return value
    truncated = true
    return null
  }
  const list = (values: string[]) => {
    if (values.length > MAX_PACKAGE_METADATA_ITEMS) truncated = true
    return values.slice(0, MAX_PACKAGE_METADATA_ITEMS).map((value) =>
      bounded(value, MAX_PACKAGE_METADATA_ITEM_TEXT))
  }
  return {
    ...entry,
    authors: list(entry.authors),
    license: bounded(entry.license, 256),
    description: bounded(entry.description, 4_096),
    homepage: optional(entry.homepage),
    repository: optional(entry.repository),
    keywords: list(entry.keywords),
    categories: list(entry.categories),
    disciplines: list(entry.disciplines),
    compiler: entry.compiler === null ? null : bounded(entry.compiler, 256),
    universeUrl: packageUniverseUrl(entry),
    skillPaths: hints.skillPaths,
    ...(hints.recipePath ? { recipePath: hints.recipePath } : {}),
    ...(hints.demoPath ? { demoPath: hints.demoPath } : {}),
    ...(truncated ? { metadataTruncated: true } : {})
  }
}

async function optionalEnrichment<T>(load: () => Promise<T | null>): Promise<{
  value: T | null
  available: boolean
}> {
  try {
    const value = await load()
    return { value, available: value !== null }
  } catch {
    return { value: null, available: false }
  }
}

function parsePackageSkillMap(value: string): PackageSkillMap {
  const parsed: unknown = JSON.parse(value)
  if (!isRecord(parsed)) throw new Error('Invalid packaged package-to-Skill map')
  return {
    defaultPaths: skillPathArray(parsed.default_paths, true),
    categoryRoutes: routeMap(parsed.category_routes),
    disciplineRoutes: routeMap(parsed.discipline_routes),
    packageRoutes: packageRouteMap(parsed.package_routes)
  }
}

function parsePackageRecipeIndex(value: string): PackageRecipeIndex {
  const parsed: unknown = JSON.parse(value)
  if (!isRecord(parsed) || !Array.isArray(parsed.packages)) {
    throw new Error('Invalid packaged package recipe index')
  }
  const entries: Array<[string, PackageRecipeRoute]> = []
  for (const recipe of parsed.packages) {
    if (!isRecord(recipe) || typeof recipe.name !== 'string') continue
    const resourcePath = (value: unknown): string | undefined => {
      if (typeof value !== 'string') return undefined
      return skillPath(`_shared/packages/${value}`, false)
    }
    entries.push([recipe.name.toLowerCase(), {
      searchTerms: recipe.search_terms === undefined
        ? []
        : stringArray(recipe.search_terms),
      ...(resourcePath(recipe.readme_path)
        ? { recipePath: resourcePath(recipe.readme_path) }
        : {}),
      ...(resourcePath(recipe.demo_path)
        ? { demoPath: resourcePath(recipe.demo_path) }
        : {})
    }])
  }
  return Object.fromEntries(entries)
}

function routeMap(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(Object.entries(value).map(([key, paths]) => [
    key.toLowerCase(),
    skillPathArray(paths, true)
  ]))
}

function packageRouteMap(
  value: unknown
): PackageSkillMap['packageRoutes'] {
  if (!isRecord(value)) return {}
  const entries: Array<[string, { skillPaths: string[]; recipePath?: string }]> = []
  for (const [name, route] of Object.entries(value)) {
    if (!isRecord(route)) continue
    const recipePath = typeof route.recipe_path === 'string'
      ? skillPath(route.recipe_path, false)
      : undefined
    entries.push([name.toLowerCase(), {
      skillPaths: skillPathArray(route.skill_paths, true),
      ...(recipePath ? { recipePath } : {})
    }])
  }
  return Object.fromEntries(entries)
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error('Invalid packaged package-to-Skill path list')
  }
  return value
}

function skillPathArray(value: unknown, skill: boolean): string[] {
  return [...new Set(stringArray(value).map((path) => skillPath(path, skill)))]
}

function skillPath(value: string, skill: boolean): string {
  if (!isCanonicalVirtualWorkspaceRelativePath(value) ||
    (skill && !value.endsWith('/SKILL.md'))) {
    throw new Error('Invalid canonical packaged Skill resource path')
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
