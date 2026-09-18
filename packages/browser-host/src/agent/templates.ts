import type { TemplateInspectionRequest, TemplateInspectionSuccess, TemplateMaterializationResult } from '@tylina/templates/inspection'
import { MAX_INSPECTION_DEPTH, MAX_INSPECTION_FILES, MAX_INSPECTION_IMAGE_BYTES,
  requireInspectionRequest, templateInspectionText } from '@tylina/templates/inspection-content'
import { chooseTemplateMaterializationPlan, TemplateMaterializationConflict, MAX_MATERIALIZED_TEMPLATE_FILES,
  MAX_MATERIALIZED_TEMPLATE_FILE_BYTES, MAX_MATERIALIZED_TEMPLATE_TOTAL_BYTES } from '@tylina/templates/materialization'
import { joinTemplatePath, normalizePortableRelativePath } from '@tylina/templates/paths'
import { imageMimeTypeForFileName } from '@tylina/editor-host/image-types'
import { createWorkspacePathChild, createWorkspacePathParent, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { inspectTylinaMcpTemplate, listTylinaMcpTemplates } from '@tylina/agent-tools/templates'
import type { TylinaMcpTemplateToolMethods } from '@tylina/agent-tools/template-tools'
import { sha256 } from '@tylina/agent-tools/crypto'
import { loadAsset } from '@tylina/wasm-runtime/assets'
import type { createBrowserTemplates } from '../templates'
import type { ImportedFile } from '../workspace/bytes'
import { encodeBase64 } from '../workspace/bytes'
import { agentWorkspaceFileBytes, type createAgentWorkspace } from './workspace'

export type BrowserAgentTemplates = Pick<ReturnType<typeof createBrowserTemplates>,
  'prepareTemplate' | 'loadCatalogSnapshot' | 'baseUrl' | 'library'>

export function createAgentTemplateTools(templates: BrowserAgentTemplates, workspace: ReturnType<typeof createAgentWorkspace>,
  signal: AbortSignal, modified: (kind: 'document' | 'artifact') => void): TylinaMcpTemplateToolMethods {
  return {
    async listTemplates(request) {
      signal.throwIfAborted()
      const result = await listTylinaMcpTemplates({ loadCatalog: templates.loadCatalogSnapshot, request })
      signal.throwIfAborted()
      return result
    },
    inspectTemplate: (request) => inspectTylinaMcpTemplate({ request,
      inspectTemplate: (request) => inspectBrowserTemplate(templates, request, signal) }),
    async materializeTemplate(request): Promise<TemplateMaterializationResult> {
      try {
        const prepared = await templates.prepareTemplate(request.spec, signal)
        signal.throwIfAborted()
        const before = workspace.snapshot(), rootPath = before.rootPath
        if (!prepared.files.length || prepared.files.length > MAX_MATERIALIZED_TEMPLATE_FILES) throw new Error('Template has an unsupported number of files')
        const entrypoint = normalizePortableRelativePath(prepared.entrypoint, 'Template entrypoint')
        if (!prepared.files.some((file) => file.path === entrypoint)) throw new Error('Template entrypoint is missing')
        let size = 0
        const sources = new Map<string, ImportedFile>()
        for (const file of prepared.files) {
          const path = normalizePortableRelativePath(file.path, 'Template file')
          if (path !== file.path || sources.has(path)) throw new Error('Template contains conflicting file paths')
          size += file.bytes.length
          if (file.bytes.length > MAX_MATERIALIZED_TEMPLATE_FILE_BYTES || size > MAX_MATERIALIZED_TEMPLATE_TOTAL_BYTES) throw new Error('Template exceeds the materialization byte budget')
          sources.set(path, file)
        }
        const { plan, relocated, avoidedConflicts } = await chooseTemplateMaterializationPlan({
          template: prepared.template, destination: request.destination,
          async planAt(destination) {
            const files = []
            for (const file of sources.values()) {
              signal.throwIfAborted()
              const relative = joinTemplatePath(destination, file.path)
              const path = createWorkspacePathChild({ rootPath, relativePath: relative })
              const current = agentWorkspaceFileBytes(before, path)
              const expectedVersion = current === null ? null : await sha256(current)
              let conflict = Boolean(before.folders?.includes(path)) ||
                (current !== null && !sameBytes(current, file.bytes))
              let parent = createWorkspacePathParent(path)
              while (createWorkspacePathRelative({ rootPath, path: parent })) {
                if (before.files[parent] || before.resources[parent]) conflict = true
                parent = createWorkspacePathParent(parent)
              }
              files.push({ file: relative, bytes: file.bytes as Uint8Array<ArrayBuffer>, expectedVersion,
                action: conflict ? 'conflict' : current === null ? 'create' : 'unchanged' })
            }
            return { destination, files, conflicts: files.filter((file) => file.action === 'conflict').map((file) => file.file).sort() }
          }
        })
        // Include identical files in the compare-and-swap: changing one while awaiting
        // persistence must fail the complete materialization, never silently bless it.
        await workspace.apply(plan.files, signal)
        const paths = (action: string) => plan.files.filter((file) => file.action === action).map((file) => file.file).sort()
        const createdFiles = paths('create')
        if (createdFiles.length) modified('document')
        try { templates.library.recent(prepared.template) } catch { /* Recents cannot undo a completed file transaction. */ }
        const { source, spec, name, version } = prepared.template
        return { available: true, template: { source, spec, name, version }, destination: plan.destination,
          entrypoint: joinTemplatePath(plan.destination, entrypoint), relocated, createdFiles,
          unchangedFiles: paths('unchanged'), avoidedConflicts }
      } catch (error) {
        signal.throwIfAborted()
        return { available: false, spec: request.spec, error: (error instanceof Error ? error.message : String(error)).slice(0, 2048),
          ...(error instanceof TemplateMaterializationConflict ? { conflicts: error.conflicts } : {}) }
      }
    }
  }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

async function inspectBrowserTemplate(templates: BrowserAgentTemplates, request: TemplateInspectionRequest,
  signal: AbortSignal): Promise<TemplateInspectionSuccess> {
  requireInspectionRequest(request)
  const prepared = await templates.prepareTemplate(request.spec, signal)
  const result: TemplateInspectionSuccess = { available: true, template: prepared.template }
  const text = async (file: ImportedFile | null, mediaType?: 'application/toml' | 'text/x-typst') => file === null ? null
    : templateInspectionText({ path: file.path, mediaType: mediaType ?? (file.path.endsWith('.typ') ? 'text/x-typst'
      : file.path.endsWith('.md') ? 'text/markdown' : 'text/plain'), bytes: file.bytes.length,
    prefix: file.bytes })
  if (request.include.includes('documentation')) result.documentation = await text(prepared.documentation)
  if (request.include.includes('manifest')) result.manifest = await text(prepared.manifest, 'application/toml')
  if (request.include.includes('entrypoint')) {
    const file = prepared.files.find((file) => file.path === prepared.entrypoint)
    if (!file) throw new Error('The template entrypoint is missing')
    result.entrypoint = (await text(file, 'text/x-typst'))!
  }
  if (request.include.includes('files')) {
    const paths = prepared.files.map((file) => file.path).sort().filter((path) => path.split('/').length - 1 <= MAX_INSPECTION_DEPTH).slice(0, MAX_INSPECTION_FILES)
    result.files = { paths, truncated: paths.length < prepared.files.length }
  }
  if (request.include.includes('thumbnail')) {
    const value = prepared.template.thumbnailUrl
    if (!value) result.thumbnail = null
    else {
      const url = new URL(value, templates.baseUrl)
      const bundled = prepared.template.source !== 'typst-universe'
      const allowed = bundled ? url.origin === templates.baseUrl.origin && url.pathname.startsWith(new URL('template-previews/', templates.baseUrl).pathname)
        : url.protocol === 'https:' && url.host === 'packages.typst.org' && url.pathname.startsWith('/preview/thumbnails/')
      if (!allowed || url.username || url.password || url.search || url.hash) throw new Error('Template thumbnail is outside its trusted asset directory')
      const mimeType = imageMimeTypeForFileName(url.pathname)
      if (!mimeType || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mimeType)) throw new Error('Unsupported template thumbnail type')
      const bytes = await loadAsset({ url: url.href, maxBytes: MAX_INSPECTION_IMAGE_BYTES, signal, redirect: 'error' })
      result.thumbnail = {
        url: url.href,
        mimeType,
        bytes: bytes.length,
        base64: encodeBase64(bytes)
      }
    }
  }
  signal.throwIfAborted()
  return result
}
