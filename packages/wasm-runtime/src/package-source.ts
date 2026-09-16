import type { TypstPackageCatalogEntry } from '@tylina/templates/package-catalog'
import type {
  PackageInspectionRequest,
  PackageInspectionResult
} from '@tylina/templates/package-inspection'

/** Resolve and inspect one exact package in a temporary Worker. */
export function inspectPackageArchive(
  entry: TypstPackageCatalogEntry,
  request: PackageInspectionRequest,
  signal: AbortSignal
): Promise<PackageInspectionResult> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('./package-source-worker.ts', import.meta.url),
      { type: 'module', name: 'Tylina package inspection' }
    )
    const finish = () => {
      worker.terminate()
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      finish()
      reject(signal.reason)
    }
    const timeout = setTimeout(() => {
      finish()
      reject(new Error('Package inspection timed out. Try again.'))
    }, 180_000)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      finish()
      if (data.error) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = (event) => {
      finish()
      reject(new Error(event.message || 'Package inspection failed'))
    }
    worker.onmessageerror = () => {
      finish()
      reject(new Error('Could not receive the package inspection'))
    }
    worker.postMessage({ entry, request })
  })
}
