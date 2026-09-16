import { inspectPackageArchive } from '@tylina/wasm-runtime/packages'
import {
  loadTypstPreviewPackageCatalog
} from '@tylina/templates/package-index'
import { requirePackageInspectionRequest } from '@tylina/templates/package-inspection'
import type { InspectPackage, LoadPackageCatalog } from '@tylina/agent-tools/package-tools'

const PACKAGE_CATALOG_TTL_MS = 10 * 60 * 1_000

/** Browser package discovery and inspection share one exact official catalog snapshot. */
export function createBrowserAgentPackages(lifetime: AbortSignal): {
  loadCatalog: LoadPackageCatalog
  inspectPackage: InspectPackage
} {
  let cache: {
    value: Awaited<ReturnType<typeof loadTypstPreviewPackageCatalog>>
    expiresAt: number
  } | null = null

  const loadCatalog: LoadPackageCatalog = async (signal) => {
    const operation = signal
      ? AbortSignal.any([signal, lifetime])
      : lifetime
    operation.throwIfAborted()
    if (cache && cache.expiresAt > Date.now()) return cache.value
    const value = await loadTypstPreviewPackageCatalog(fetch, operation)
    operation.throwIfAborted()
    cache = { value, expiresAt: Date.now() + PACKAGE_CATALOG_TTL_MS }
    return value
  }

  return {
    loadCatalog,
    async inspectPackage(request, signal) {
      requirePackageInspectionRequest(request)
      const operation = signal
        ? AbortSignal.any([signal, lifetime])
        : lifetime
      const entry = (await loadCatalog(operation)).find((candidate) =>
        candidate.spec === request.spec)
      if (!entry) throw new Error(`Unknown exact package version: ${request.spec}`)
      return inspectPackageArchive(entry, request, operation)
    }
  }
}
