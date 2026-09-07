import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'
import type { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'
import { templateCatalogSourceRank } from '@tylina/editor-host/template-gallery'
import { createTemplateRegistry, createTemplatePackageResolver } from '@tylina/templates/node/registry'
import { createTinymistTemplatePackageResolver } from '@tylina/templates/node/package-scaffold'
import { loadTypstPreviewTemplateCatalog } from '@tylina/templates/node/package-index'
import { loadBundledSlideThemeCatalog, createBundledSlideThemeResolver } from '@tylina/templates/node/bundled-slides'
import { loadBundledScenarioCatalog, createBundledScenarioResolver } from '@tylina/templates/node/bundled-scenarios'
import { TemplateMaterializationConflict } from '@tylina/templates/materialization'
import type { TemplateCatalogSnapshot } from '@tylina/templates/catalog'
import { listTylinaMcpTemplates, inspectTylinaMcpTemplate } from '@tylina/agent-tools/templates'
import type { TylinaMcpTemplateToolMethods } from '@tylina/agent-tools/template-tools'
import { materializeLocalTemplate } from './local-template-files'

export function createLocalTemplates(root: string, process: LspProcessOptions,
  skillsRoot: string | null, previewsRoot: string | undefined, files: ReturnType<typeof createNodeWorkspaceFileCommands>): TylinaMcpTemplateToolMethods {
  let cache: { snapshot: TemplateCatalogSnapshot; expires: number } | undefined
  async function catalog(signal?: AbortSignal): Promise<TemplateCatalogSnapshot> {
    signal?.throwIfAborted()
    if (cache && cache.expires > Date.now()) return cache.snapshot
    const network = AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])])
    const sources = ['typst-universe', 'tylina-slides', 'tylina-scenarios'] as const
    const results = await Promise.allSettled([
      loadTypstPreviewTemplateCatalog((input, init) => fetch(input, { ...init, signal: network })),
      skillsRoot ? loadBundledSlideThemeCatalog({ skillsRootPath: skillsRoot, previewRootPath: previewsRoot ? join(previewsRoot, 'slides') : undefined }) : Promise.resolve([]),
      skillsRoot ? loadBundledScenarioCatalog({ skillsRootPath: skillsRoot, previewRootPath: previewsRoot ? join(previewsRoot, 'scenarios') : undefined }) : Promise.resolve([])
    ])
    signal?.throwIfAborted()
    const templates = results.flatMap((result) => result.status === 'fulfilled' ? result.value : [])
      .sort((a, b) => templateCatalogSourceRank(a.source) - templateCatalogSourceRank(b.source) || a.name.localeCompare(b.name, 'en'))
    const unavailableSources = sources.filter((_, index) => results[index].status === 'rejected' || (index > 0 && !skillsRoot))
    if (!templates.length && results[0].status === 'rejected') throw new Error('Template catalog is unavailable; check network access to packages.typst.org')
    const snapshot = { templates, unavailableSources }
    cache = { snapshot, expires: Date.now() + (unavailableSources.length ? 10_000 : 300_000) }
    return snapshot
  }
  // Each resolve owns its LSP process. Cancellation of a download cannot stop another command's engine.
  async function withRegistry<T>(signal: AbortSignal | undefined, work: (context: {
    registry: ReturnType<typeof createTemplateRegistry>; resolveTemplate: ReturnType<typeof createTemplatePackageResolver>
  }) => Promise<T>): Promise<T> {
    signal?.throwIfAborted()
    const language = createSourceEditorLanguageService(process)
    let ready: Promise<void> | undefined
    const universe = createTinymistTemplatePackageResolver({ async executeTinymistCommand(command, args) {
      ready ??= (async () => {
        await language.request('initialize', { processId: null, rootUri: pathToFileURL(root).href,
          capabilities: { workspace: { configuration: true } }, initializationOptions: createTinymistClientConfiguration() }, signal)
        await language.notify('initialized', {})
      })()
      await ready
      return language.request('workspace/executeCommand', { command, arguments: args }, signal)
    } })
    const loadSource = async (source: string) => (await catalog(signal)).templates.filter((template) => template.source === source)
    const unavailable = async (): Promise<never> => { throw new Error('Install tylina-web-assets to use bundled templates') }
    const resolveTemplate = createTemplatePackageResolver({ typstUniverse: universe,
      tylinaSlides: skillsRoot ? createBundledSlideThemeResolver({ skillsRootPath: skillsRoot,
        previewRootPath: previewsRoot ? join(previewsRoot, 'slides') : undefined, loadCatalog: () => loadSource('tylina-slides') }) : unavailable,
      tylinaScenarios: skillsRoot ? createBundledScenarioResolver({ skillsRootPath: skillsRoot,
        previewRootPath: previewsRoot ? join(previewsRoot, 'scenarios') : undefined, loadCatalog: () => loadSource('tylina-scenarios') }) : unavailable })
    const registry = createTemplateRegistry({ loadUniverseCatalog: async () => (await catalog(signal)).templates, resolveTemplate, signal })
    try {
      const result = await work({ registry, resolveTemplate })
      signal?.throwIfAborted()
      return result
    } finally { language.dispose?.() }
  }
  return {
    async listTemplates(request, signal) {
      const result = await listTylinaMcpTemplates({ loadCatalog: () => catalog(signal), request })
      signal?.throwIfAborted()
      return result
    },
    inspectTemplate: (request, signal) => withRegistry(signal, ({ registry }) =>
      inspectTylinaMcpTemplate({ request, inspectTemplate: registry.inspectTemplate })),
    async materializeTemplate(request, signal) {
      try {
        return await withRegistry(signal, async ({ registry, resolveTemplate }) => {
          const template = (await registry.loadCatalog()).find(({ spec }) => spec === request.spec)
          if (!template) throw new Error(`Unknown template: ${request.spec}`)
          const resolved = await resolveTemplate(template)
          return materializeLocalTemplate(root, files, template, resolved, request.destination, signal)
        })
      } catch (error) {
        signal?.throwIfAborted()
        return { available: false, spec: request.spec, error: error instanceof Error ? error.message.slice(0, 2048) : 'Template creation failed',
          ...(error instanceof TemplateMaterializationConflict ? { conflicts: error.conflicts } : {}) }
      }
    }
  }
}
