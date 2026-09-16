import { pathToFileURL } from 'node:url'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'
import { loadTypstPreviewPackageCatalog } from '@tylina/templates/node/package-index'
import { createTinymistPackageInspector } from '@tylina/templates/node/package-source'
import type { InspectPackage } from '@tylina/agent-tools/package-tools'

const PACKAGE_CATALOG_TTL_MS = 10 * 60 * 1_000

/** Standalone SDK inspection owns one cancellable Tinymist process per request. */
export function createLocalPackageInspector(
  root: string,
  process: LspProcessOptions
): InspectPackage {
  let catalogCache: {
    entries: Awaited<ReturnType<typeof loadTypstPreviewPackageCatalog>>
    expiresAt: number
  } | null = null
  const loadCatalog = async (signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (catalogCache && catalogCache.expiresAt > Date.now()) {
      return catalogCache.entries
    }
    const entries = await loadTypstPreviewPackageCatalog(fetch, signal)
    signal?.throwIfAborted()
    catalogCache = { entries, expiresAt: Date.now() + PACKAGE_CATALOG_TTL_MS }
    return entries
  }

  return async (request, signal) => {
    signal?.throwIfAborted()
    const language = createSourceEditorLanguageService(process)
    let ready: Promise<void> | null = null
    const inspect = createTinymistPackageInspector({
      loadCatalog,
      executeTinymistCommand: async (command, args, requestSignal) => {
        const operation = requestSignal ?? signal
        ready ??= (async () => {
          await language.request('initialize', {
            processId: null,
            rootUri: pathToFileURL(root).href,
            capabilities: { workspace: { configuration: true } },
            initializationOptions: createTinymistClientConfiguration()
          }, operation)
          await language.notify('initialized', {})
        })()
        await ready
        operation?.throwIfAborted()
        return language.request('workspace/executeCommand', {
          command,
          arguments: args
        }, operation)
      }
    })
    try {
      const result = await inspect(request, signal)
      signal?.throwIfAborted()
      return result
    } finally {
      language.dispose?.()
    }
  }
}
