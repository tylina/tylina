import type { TypstPackageCatalogEntry } from './package-catalog'
import {
  inspectResolvedPackage,
  requirePackageInspectionRequest,
  type PackageInspectionRequest,
  type PackageInspectionResult,
  type ResolvePackageSource
} from './package-inspection'

export const DEFAULT_PACKAGE_INSPECTION_CATALOG_TTL_MS = 10 * 60 * 1_000

export type LoadPackageInspectionCatalog = (
  signal?: AbortSignal
) => Promise<TypstPackageCatalogEntry[]>

export type InspectPackage = (
  request: PackageInspectionRequest,
  signal?: AbortSignal
) => Promise<PackageInspectionResult>

export function createPackageInspector({
  loadCatalog,
  resolvePackage,
  now = Date.now,
  catalogTtlMs = DEFAULT_PACKAGE_INSPECTION_CATALOG_TTL_MS
}: {
  loadCatalog: LoadPackageInspectionCatalog
  resolvePackage: ResolvePackageSource
  now?: () => number
  catalogTtlMs?: number
}): InspectPackage {
  if (!Number.isFinite(catalogTtlMs) || catalogTtlMs < 0) {
    throw new Error('Package inspection catalog cache TTL must be non-negative')
  }
  let cache: { entries: TypstPackageCatalogEntry[]; expiresAt: number } | null = null

  const catalog = async (signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (cache && cache.expiresAt > now()) return cache.entries
    const entries = await loadCatalog(signal)
    signal?.throwIfAborted()
    cache = { entries, expiresAt: now() + catalogTtlMs }
    return entries
  }

  return async (request, signal) => {
    requirePackageInspectionRequest(request)
    const entry = (await catalog(signal)).find((candidate) =>
      candidate.spec === request.spec)
    if (!entry) throw new Error(`Unknown exact package version: ${request.spec}`)
    return inspectResolvedPackage({ entry, request, resolvePackage, signal })
  }
}
