import {
  loadTypstPreviewPackageCatalog,
  TYPST_PREVIEW_PACKAGE_INDEX_URL
} from '@tylina/templates/package-index'
import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'
import type { ReadTylinaMcpSkillResource } from './skills'

export const DEFAULT_MCP_PACKAGE_LIMIT = 12
export const MAX_MCP_PACKAGE_LIMIT = 50
export const MAX_MCP_PACKAGE_QUERY_LENGTH = 256
export const MAX_MCP_PACKAGE_FILTER_LENGTH = 128
const PACKAGE_CATALOG_TTL_MS = 10 * 60 * 1_000
const PACKAGE_SKILL_MAP_PATH = '_shared/packages/skill-map.json'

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
}

export type TylinaMcpPackageListResult = {
  available: true
  source: 'typst-universe'
  sourceUrl: string
  catalogCount: number
  matchedCount: number
  offset: number
  limit: number
  returnedCount: number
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
}

export function createTylinaMcpPackageToolMethods({
  loadPackageCatalog = (signal) => loadTypstPreviewPackageCatalog(fetch, signal),
  readSkillResource
}: {
  loadPackageCatalog?: LoadPackageCatalog
  readSkillResource?: ReadTylinaMcpSkillResource
}): TylinaMcpPackageToolMethods {
  let catalogCache: { entries: TypstPackageCatalogEntry[]; expiresAt: number } | null = null
  let skillMapCache: PackageSkillMap | null | undefined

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
    if (!readSkillResource) return skillMapCache = null
    const resource = await readSkillResource({ path: PACKAGE_SKILL_MAP_PATH })
    if (!resource.available) return skillMapCache = null
    skillMapCache = parsePackageSkillMap(resource.content)
    return skillMapCache
  }

  return {
    async listPackages(request, signal) {
      try {
        const [catalog, skillMap] = await Promise.all([
          loadCatalog(signal),
          loadSkillMap()
        ])
        signal?.throwIfAborted()
        const query = request.query?.trim().toLocaleLowerCase() ?? ''
        const category = request.category?.trim().toLocaleLowerCase()
        const discipline = request.discipline?.trim().toLocaleLowerCase()
        const matches = catalog
          .filter((entry) => !category || includesFolded(entry.categories, category))
          .filter((entry) => !discipline || includesFolded(entry.disciplines, discipline))
          .map((entry) => ({ entry, score: packageSearchScore(entry, query) }))
          .filter(({ score }) => score >= 0)
          .sort((left, right) => right.score - left.score ||
            left.entry.name.localeCompare(right.entry.name, 'en'))
        const selected = matches.slice(request.offset, request.offset + request.limit)
        const packages = selected.map(({ entry }) => ({
          ...entry,
          universeUrl: packageUniverseUrl(entry),
          ...packageSkillHints(entry, skillMap)
        }))
        return {
          available: true,
          source: 'typst-universe',
          sourceUrl: TYPST_PREVIEW_PACKAGE_INDEX_URL,
          catalogCount: catalog.length,
          matchedCount: matches.length,
          offset: request.offset,
          limit: request.limit,
          returnedCount: packages.length,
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
    }
  }
}

function packageSearchScore(entry: TypstPackageCatalogEntry, query: string): number {
  if (!query) return 0
  const name = entry.name.toLocaleLowerCase()
  const spec = entry.spec.toLocaleLowerCase()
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
    ...entry.disciplines
  ].map((value) => value.toLocaleLowerCase())
  const terms = query.split(/\s+/u).filter(Boolean)
  if (!terms.every((term) => fields.some((field) => field.includes(term)))) return -1
  return 20 + terms.filter((term) => name.includes(term)).length * 4 +
    terms.filter((term) => entry.keywords.some((keyword) =>
      keyword.toLocaleLowerCase().includes(term))).length
}

function includesFolded(values: string[], expected: string): boolean {
  return values.some((value) => value.toLocaleLowerCase() === expected)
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

function packageSkillHints(
  entry: TypstPackageCatalogEntry,
  map: PackageSkillMap | null
): { skillPaths: string[]; recipePath?: string } {
  if (!map) return { skillPaths: [] }
  const exact = map.packageRoutes[entry.name.toLocaleLowerCase()]
  const paths = new Set(map.defaultPaths)
  if (exact) {
    for (const path of exact.skillPaths) paths.add(path)
  } else {
    for (const category of entry.categories) {
      for (const path of map.categoryRoutes[category.toLocaleLowerCase()] ?? []) paths.add(path)
    }
    for (const discipline of entry.disciplines) {
      for (const path of map.disciplineRoutes[discipline.toLocaleLowerCase()] ?? []) paths.add(path)
    }
  }
  return {
    skillPaths: [...paths],
    ...(exact?.recipePath ? { recipePath: exact.recipePath } : {})
  }
}

function parsePackageSkillMap(value: string): PackageSkillMap {
  const parsed: unknown = JSON.parse(value)
  if (!isRecord(parsed)) throw new Error('Invalid packaged package-to-Skill map')
  return {
    defaultPaths: stringArray(parsed.default_paths),
    categoryRoutes: routeMap(parsed.category_routes),
    disciplineRoutes: routeMap(parsed.discipline_routes),
    packageRoutes: packageRouteMap(parsed.package_routes)
  }
}

function routeMap(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(Object.entries(value).map(([key, paths]) => [
    key.toLocaleLowerCase(),
    stringArray(paths)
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
      ? route.recipe_path
      : undefined
    entries.push([name.toLocaleLowerCase(), {
      skillPaths: stringArray(route.skill_paths),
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
