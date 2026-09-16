/// <reference lib="webworker" />
import { prepare_package_inspection } from '../generated/asset-urls.js'
import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'
import { DOCUMENTATION_FILE_NAMES } from '@tylina/templates/inspection-content'
import {
  inspectResolvedPackage,
  requirePackageInspectionRequest,
  type PackageInspectionRequest,
  type ResolvedPackageSource
} from '@tylina/templates/package-inspection'
import { initializeCompilerModule } from './compiler-assets'
import { loadAsset } from './asset-cache'

interface PreparedPackageInspection {
  entrypoint: string
  texts: Array<{
    path: string
    bytes: number
    prefix: Uint8Array<ArrayBuffer>
  }>
  files: { paths: string[]; truncated: boolean } | null
}

const worker = self as unknown as DedicatedWorkerGlobalScope
worker.onmessage = async ({ data }: MessageEvent<{
  entry: TypstPackageCatalogEntry
  request: PackageInspectionRequest
}>) => {
  try {
    requirePackageInspectionRequest(data.request)
    if (data.entry.namespace !== 'preview') {
      throw new Error('This browser uses the Typst preview registry for package inspection')
    }
    await initializeCompilerModule()
    const url = new URL(
      `${encodeURIComponent(data.entry.name)}-${encodeURIComponent(data.entry.version)}.tar.gz`,
      'https://packages.typst.org/preview/'
    ).href
    let prepared: PreparedPackageInspection | undefined
    await loadAsset({
      url,
      maxBytes: 64 * 1024 * 1024,
      redirect: 'error',
      validate(bytes) {
        const sections = new Set(data.request.include)
        prepared = prepare_package_inspection(
          data.entry.spec,
          bytes,
          {
            selectedPaths: [
              ...(sections.has('documentation') ? DOCUMENTATION_FILE_NAMES : []),
              ...(sections.has('manifest') ? ['typst.toml'] : []),
              ...(sections.has('source') && data.request.path
                ? [data.request.path]
                : [])
            ],
            includeEntrypoint: sections.has('entrypoint'),
            includeFiles: sections.has('files')
          }
        ) as PreparedPackageInspection
      }
    })
    const result = await inspectResolvedPackage({
      entry: data.entry,
      request: data.request,
      resolvePackage: async () => memoryPackageSource(prepared!)
    })
    worker.postMessage({ result })
  } catch (error) {
    worker.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}

function memoryPackageSource(
  prepared: PreparedPackageInspection
): ResolvedPackageSource {
  const texts = new Map(prepared.texts.map((file) => [file.path, file]))
  return {
    entrypoint: prepared.entrypoint,
    async readFile(path, maximumBytes) {
      const file = texts.get(path)
      return file
        ? {
            path,
            bytes: file.bytes,
            prefix: file.prefix.slice(0, maximumBytes) as Uint8Array<ArrayBuffer>
          }
        : null
    },
    async listFiles({ limit, maxDepth }) {
      const inventory = prepared.files ?? { paths: [], truncated: false }
      const visible = inventory.paths
        .filter((path) => path.split('/').length - 1 <= maxDepth)
        .sort((left, right) => left.localeCompare(right, 'en'))
      return {
        paths: visible.slice(0, limit),
        truncated: inventory.truncated ||
          visible.length < inventory.paths.length ||
          visible.length > limit
      }
    }
  }
}
