const TOOL = {
  presenter: 'tylina_presenter',
  viewState: 'tylina_view_state',
  setView: 'tylina_set_view',
  editorContext: 'tylina_editor_context',
  workspaceInfo: 'tylina_workspace_info',
  setMainFile: 'tylina_set_main_file',
  exportDocument: 'tylina_export_document',
  importDocument: 'tylina_import_document',
  listTemplates: 'tylina_list_templates',
  inspectTemplate: 'tylina_inspect_template',
  materializeTemplate: 'tylina_materialize_template',
  listPackages: 'tylina_list_packages',
  inspectPackage: 'tylina_inspect_package',
  searchImages: 'tylina_search_images',
  importImage: 'tylina_import_image',
  readSkillResource: 'tylina_read_skill_resource',
  validateDocument: 'tylina_validate_document',
  evaluateDocument: 'tylina_evaluate_document',
  documentOutline: 'tylina_document_outline',
  semanticTargets: 'tylina_semantic_targets',
  renderSummary: 'tylina_render_summary',
  renderOverview: 'tylina_render_overview',
  renderPage: 'tylina_render_page'
} as const

export const MAX_TYLINA_TOOL_TEXT_CODE_UNITS = 64 * 1024
const MAX_RENDERED_LIST_ITEMS = 100
const MAX_RENDER_DEPTH = 8
const MAX_RENDERED_VALUE_CODE_UNITS = 16 * 1024
const MAX_INSPECTION_SECTION_CODE_UNITS = 12 * 1024
const TRUNCATED_OUTPUT_NOTICE =
  '\n\n[Readable tool output truncated. Re-run with a narrower query, include, path, page, or offset.]'
const SKILL_RESOURCE_TRUNCATED_OUTPUT_NOTICE =
  '\n\n[Skill resource content truncated at the model result limit; read a more focused resource.]'

interface RenderState {
  remaining: number
  seen: WeakSet<object>
  truncated: boolean
}

/**
 * The structured value is the programmatic contract. This projection is the
 * bounded, readable evidence shown to a model and reused by host renderers.
 */
export function renderTylinaToolResult(name: string, value: object): string {
  const result = record(value)
  if (!result) return 'Tylina returned an empty result.'
  const rendered = (() => {
    switch (name) {
      case TOOL.presenter: return renderPresenter(result)
      case TOOL.viewState:
      case TOOL.setView: return renderViews(result)
      case TOOL.editorContext: return renderEditorContext(result)
      case TOOL.workspaceInfo: return renderWorkspace(result)
      case TOOL.setMainFile: return renderMainFile(result)
      case TOOL.exportDocument: return renderExport(result)
      case TOOL.importDocument: return renderImport(result)
      case TOOL.listTemplates: return renderTemplateList(result)
      case TOOL.inspectTemplate: return renderInspection(result, 'Template')
      case TOOL.materializeTemplate: return renderTemplateMaterialization(result)
      case TOOL.listPackages: return renderPackageList(result)
      case TOOL.inspectPackage: return renderInspection(result, 'Package')
      case TOOL.searchImages: return renderImageSearch(result)
      case TOOL.importImage: return renderImageImport(result)
      case TOOL.readSkillResource:
        return result.available === true && typeof result.content === 'string'
          ? renderSkillResourceContent(result.content)
          : renderUnavailable(result, 'Skill resource')
      case TOOL.validateDocument: return renderValidation(result)
      case TOOL.evaluateDocument: return renderEvaluation(result)
      case TOOL.documentOutline: return renderOutline(result)
      case TOOL.semanticTargets: return renderTargets(result)
      case TOOL.renderSummary: return renderSummary(result)
      case TOOL.renderOverview: return renderOverview(result)
      case TOOL.renderPage: return renderPage(result)
      default: return renderReadableValue(result)
    }
  })()
  return boundedToolText(rendered)
}

export function renderReadableValue(value: unknown, heading?: string): string {
  const body = renderBoundedValue(value)
  return boundedToolText(heading ? `${heading}\n${body}` : body)
}

/**
 * Keep a selected Skill resource's authored text intact when it fits, while
 * applying the same model-facing budget as every other Tylina result. The
 * resource reader has a larger source-read bound so core Skill loading can
 * remain exact; this projection is the model transport boundary.
 */
export function renderSkillResourceContent(content: string): string {
  if (content.length <= MAX_TYLINA_TOOL_TEXT_CODE_UNITS) return content
  return sliceCodeUnits(
    content,
    MAX_TYLINA_TOOL_TEXT_CODE_UNITS - SKILL_RESOURCE_TRUNCATED_OUTPUT_NOTICE.length
  ) + SKILL_RESOURCE_TRUNCATED_OUTPUT_NOTICE
}

/** Human-facing invocation details; the transport keeps the original arguments separately. */
export function renderToolInvocation(name: string, input: unknown): string {
  const value = parseInvocationInput(input)
  const request = record(value)
  if (name === 'tylina' && request && typeof request.command === 'string') {
    const args = record(request.args)
    return boundedToolText([
      `Command: ${request.command}`,
      args && Object.keys(args).length
        ? `Arguments:\n${renderBoundedValue(args)}`
        : 'Arguments: none'
    ].join('\n'))
  }
  if (request && typeof request.file_path === 'string' && ['edit', 'write'].includes(name)) {
    const body = name === 'edit' ? request.new_string : request.content
    const preview = typeof body === 'string'
      ? boundedFragment(body, 240).replace(/\s+/gu, ' ').trim()
      : 'unavailable'
    return boundedToolText([
      `${humanize(name)} arguments:`,
      `File path: ${display(request.file_path)}`,
      `Replacement length: ${typeof body === 'string' ? body.length : 'unknown'} code unit(s)`,
      ...(name === 'edit'
        ? [
            `Match length: ${typeof request.old_string === 'string' ? request.old_string.length : 'unknown'} code unit(s)`,
            `Replace all: ${request.replace_all === true ? 'yes' : 'no'}`
          ]
        : []),
      `Allow compile errors: ${request.allow_compile_errors === true ? 'yes' : 'no'}`,
      `Short preview: ${preview || '(empty)'}`
    ].join('\n'))
  }
  return boundedToolText([
    `${humanize(name)} arguments:`,
    renderBoundedValue(value)
  ].join('\n'))
}

function renderPresenter(result: Record<string, unknown>): string {
  const lines = [`Presentation: ${text(result.stage, 'unknown')}`]
  if (result.page !== null && result.page !== undefined) {
    lines.push(`Page: ${scalar(result.page)}/${scalar(result.pageCount)}`)
  }
  if (typeof result.audienceFullscreen === 'boolean') {
    lines.push(`Audience fullscreen: ${yesNo(result.audienceFullscreen)}`)
  }
  if (typeof result.operationId === 'string') lines.push(`Operation: ${result.operationId}`)
  if (typeof result.message === 'string' && result.message) lines.push(`Message: ${result.message}`)
  return lines.join('\n')
}

function renderViews(result: Record<string, unknown>): string {
  const names: Record<string, string> = {
    mode: 'Mode',
    slides: 'Slides mode',
    workspace: 'Workspace sidebar',
    workspaceView: 'Workspace view',
    sidebarTool: 'Sidebar tool',
    agent: 'Agent',
    terminal: 'Terminal',
    templates: 'Templates',
    history: 'History',
    zoom: 'Preview zoom'
  }
  return [
    'Application views:',
    ...Object.entries(names).map(([key, label]) =>
      `- ${label}: ${display(result[key])}`)
  ].join('\n')
}

function renderEditorContext(result: Record<string, unknown>): string {
  const lines = [
    `Editor: ${display(result.mode)} mode, ${display(result.surface)} surface`,
    `Main file: ${display(result.mainFile)}`,
    `Active file: ${display(result.activeFile)}`,
    `Source revision: ${display(result.revision)}`,
    `Selection: ${display(result.selectionStatus)}`
  ]
  const selection = record(result.selection)
  if (selection) {
    lines.push(
      `Selection location: ${display(selection.file)} offsets ${display(selection.start)}–${display(selection.end)}`,
      `Selection kind: ${display(selection.kind)}${selection.truncated === true ? ' (truncated)' : ''}`,
      'Selected text:',
      String(selection.text ?? '')
    )
  }
  return lines.join('\n')
}

function renderWorkspace(result: Record<string, unknown>): string {
  return [
    `Workspace: ${display(result.root)}`,
    `Main file: ${display(result.mainFile)}${result.mainFileAvailable === false ? ' (unavailable)' : ''}`,
    `Known files: ${display(result.sourceFileCount)} Typst source(s), ` +
      `${display(result.resourceFileCount)} resource(s)`
  ].join('\n')
}

function renderMainFile(result: Record<string, unknown>): string {
  return [
    `Main file set to ${display(result.mainFile)} after successful compilation.`,
    `Previous main file: ${display(result.previousMainFile)}`
  ].join('\n')
}

function renderExport(result: Record<string, unknown>): string {
  const paths = strings(result.paths)
  return [
    `Exported ${display(result.mainFile)} as ${String(result.format ?? '').toUpperCase() || 'output'}.`,
    ...renderPathGroup(`Created ${paths.length} file(s)`, paths)
  ].join('\n')
}

function renderImport(result: Record<string, unknown>): string {
  const receipt = record(result.receipt)
  const write = record(result.write)
  const warnings = records(result.warnings)
  const status = result.status === 'ocr-required'
    ? 'Import paused: local OCR or allowIncomplete is required.'
    : publicationMessage(
        write,
        `Imported ${display(result.source)} to ${display(result.destination)}.`,
        `Imported ${display(result.source)} to ${display(result.destination)}, but saving is incomplete.`
      )
  return [
    status,
    ...(receipt ? [
      `Detected: ${display(receipt.sourceFormat)}, ${display(receipt.pageCount)} page(s), ` +
        `${display(receipt.textCharacters)} text character(s), ${display(receipt.resourceCount)} resource(s)`
    ] : []),
    ...renderWarnings(warnings, result.warningCount, result.warningsTruncated)
  ].join('\n')
}

function renderTemplateList(result: Record<string, unknown>): string {
  if (result.available !== true) return renderUnavailable(result, 'Template registry')
  const templates = records(result.templates)
  const lines = [
    `Templates: ${templates.length} returned, ${display(result.matchedCount)} matched ` +
      `(${display(result.catalogCount)} in catalog).`
  ]
  for (const template of templates) {
    lines.push(`- ${display(template.spec)} — ${oneLine(template.description)}`)
    const details = [
      strings(template.categories).length
        ? `categories: ${strings(template.categories).join(', ')}`
        : '',
      strings(template.disciplines).length
        ? `disciplines: ${strings(template.disciplines).join(', ')}`
        : '',
      typeof template.repository === 'string' && template.repository
        ? `repository: ${template.repository}`
        : '',
      template.metadataTruncated === true ? 'metadata truncated' : ''
    ].filter(Boolean)
    if (details.length) lines.push(`  ${details.join(' · ')}`)
  }
  const unavailableSources = strings(result.unavailableSources)
  if (unavailableSources.length) {
    lines.push(`Unavailable catalog sources: ${unavailableSources.join(', ')}.`)
  }
  if (typeof result.nextOffset === 'number') {
    lines.push(`More results: use offset ${result.nextOffset}.`)
  }
  return lines.join('\n')
}

function renderPackageList(result: Record<string, unknown>): string {
  if (result.available !== true) return renderUnavailable(result, 'Typst package index')
  const packages = records(result.packages)
  const lines = [
    `Packages: ${packages.length} returned, ${display(result.matchedCount)} matched ` +
      `(${display(result.catalogCount)} in catalog).`
  ]
  for (const item of packages) {
    lines.push(`- ${display(item.spec)} — ${oneLine(item.description)}`)
    const routes = [
      item.compiler ? `Compiler: ${display(item.compiler)}` : '',
      item.license ? `License: ${display(item.license)}` : '',
      typeof item.universeUrl === 'string' ? `Universe: ${item.universeUrl}` : '',
      typeof item.repository === 'string' && item.repository
        ? `Repository: ${item.repository}`
        : '',
      typeof item.homepage === 'string' && item.homepage
        ? `Homepage: ${item.homepage}`
        : '',
      strings(item.skillPaths).length
        ? `Skills: ${strings(item.skillPaths).join(', ')}`
        : '',
      typeof item.recipePath === 'string' ? `Recipe: ${item.recipePath}` : '',
      typeof item.demoPath === 'string' ? `Demo: ${item.demoPath}` : '',
      item.metadataTruncated === true ? 'Package metadata shortened' : ''
    ].filter(Boolean)
    lines.push(...routes.map((line) => `  ${line}`))
  }
  if (result.routingAvailable === false) {
    lines.push('Bundled Skill routes are temporarily unavailable; package results are still current.')
  }
  if (result.localizedSearchAvailable === false) {
    lines.push('Bundled localized capability terms are temporarily unavailable.')
  }
  const offset = number(result.offset)
  const returned = number(result.returnedCount)
  const matched = number(result.matchedCount)
  if (offset !== null && returned !== null && matched !== null && offset + returned < matched) {
    lines.push(`More results: use offset ${offset + returned}.`)
  }
  return lines.join('\n')
}

function renderInspection(result: Record<string, unknown>, kind: 'Template' | 'Package'): string {
  if (result.available !== true) return renderUnavailable(result, kind)
  const subject = record(kind === 'Template' ? result.template : result.package)
  const lines = [`${kind}: ${display(subject?.spec ?? subject?.name)}`]
  if (subject?.description) lines.push(oneLine(subject.description))
  if (typeof subject?.universeUrl === 'string') lines.push(`Universe: ${subject.universeUrl}`)
  if (typeof subject?.repository === 'string' && subject.repository) {
    lines.push(`Repository: ${subject.repository}`)
  }
  const entrypoint = record(subject?.template)?.entrypoint ?? subject?.entrypoint
  if (typeof entrypoint === 'string' && entrypoint) {
    lines.push(`Entrypoint: ${entrypoint}`)
  }
  if (result.routingAvailable === false) {
    lines.push('Bundled Skill routes are temporarily unavailable.')
  }
  for (const [key, label] of [
    ['documentation', 'Documentation'],
    ['manifest', 'Manifest'],
    ['entrypoint', 'Entrypoint'],
    ['source', 'Source']
  ] as const) {
    const section = record(result[key])
    if (section) lines.push(renderTextSection(label, section, key))
    else if (result[key] === null) lines.push(`${label}: unavailable`)
  }
  const files = record(result.files)
  if (files) {
    lines.push(
      `Files${files.truncated === true ? ' (truncated)' : ''}:`,
      ...renderListItems(strings(files.paths), (path) => `- ${path}`, 'file path')
    )
  }
  const thumbnail = record(result.thumbnail)
  if (thumbnail) {
    lines.push(
      `Thumbnail: ${display(thumbnail.path ?? thumbnail.url)} ` +
      `(${display(thumbnail.mimeType)}, ${display(thumbnail.bytes)} bytes)`
    )
  }
  return lines.join('\n\n')
}

function renderTextSection(
  label: string,
  section: Record<string, unknown>,
  kind: 'documentation' | 'manifest' | 'entrypoint' | 'source'
): string {
  const suffix = section.truncated === true ? ', truncated' : ''
  const content = String(section.content ?? '')
  const rendered = boundedFragment(content, MAX_INSPECTION_SECTION_CODE_UNITS)
  const readableTruncated = rendered.length < content.length
  return [
    `${label} — ${display(section.path)} (${display(section.bytes)} bytes${suffix}${
      readableTruncated ? ', shortened for this result' : ''
    })`,
    '---',
    rendered,
    '---',
    ...(readableTruncated
      ? [kind === 'source'
          ? 'Source was shortened. This file has no offset pagination; use the file inventory to select a smaller exact source file.'
          : `${label} was shortened. Re-run inspection with only the needed include.`]
      : [])
  ].join('\n')
}

function renderTemplateMaterialization(result: Record<string, unknown>): string {
  if (result.available !== true) {
    return [
      renderUnavailable(result, 'Template materialization'),
      ...renderPathGroup('Conflicting files', result.conflicts)
    ].join('\n')
  }
  const relocated = result.relocated === true
  return [
    `Materialized ${display(record(result.template)?.spec)} at ${display(result.destination)}.`,
    `Entrypoint: ${display(result.entrypoint)}`,
    `Placement: ${result.relocated === true ? 'relocated to avoid conflicts' : 'requested location'}`,
    ...(relocated
      ? [
          `Action: author the relocated scaffold in place, then call ` +
            '`document.setMain` with the returned entrypoint ' +
            `${display(result.entrypoint)}.`,
          'Keep the existing main file; do not copy or recreate this scaffold there.'
        ]
      : []),
    ...renderPathGroup('Created files', result.createdFiles),
    ...renderPathGroup('Existing identical files', result.unchangedFiles),
    ...renderPathGroup('Avoided conflicts', result.avoidedConflicts)
  ].join('\n')
}

function renderImageSearch(result: Record<string, unknown>): string {
  if (result.available !== true) return renderUnavailable(result, 'Openverse image search')
  const candidates = records(result.results)
  const lines = [
    `Openverse images for “${display(result.query)}”: ${candidates.length} returned, ` +
      `${display(result.matchedCount)} matched.`,
    `Page ${display(result.page)} of ${display(result.pageCount)}.`,
    'Review each source page and license before publication.'
  ]
  for (const candidate of candidates) {
    const license = record(candidate.license)
    const dimensions = candidate.width && candidate.height
      ? ` · ${candidate.width}×${candidate.height}`
      : ''
    lines.push(
      `- ${display(candidate.title)}${candidate.creator ? ` — ${candidate.creator}` : ''}`,
      `  id: ${display(candidate.id)} · license: ${display(license?.code)}${dimensions}`,
      `  source: ${display(candidate.sourcePageUrl)}`,
      `  attribution: ${display(candidate.attribution)}`
    )
  }
  const omitted = number(result.omittedCount)
  if (omitted !== null && omitted > 0) {
    lines.push(`${omitted} candidate(s) on this page were omitted because their metadata was invalid.`)
  }
  const page = number(result.page), pageCount = number(result.pageCount)
  if (page !== null && pageCount !== null && page < pageCount) {
    lines.push(`More results: continue with page ${page + 1}.`)
  }
  return lines.join('\n')
}

function renderImageImport(result: Record<string, unknown>): string {
  const license = record(result.license)
  const write = record(result.write)
  return [
    publicationMessage(
      write,
      `Imported image to ${display(result.destination)} ` +
        `(${display(result.mimeType)}, ${display(result.bytes)} bytes).`,
      `Imported image to ${display(result.destination)}, but saving is incomplete.`
    ),
    `License: ${display(license?.code)}; review required before publication.`,
    `Source: ${display(result.sourcePageUrl)}`,
    `Attribution: ${display(result.attribution)}`
  ].join('\n')
}

function renderValidation(result: Record<string, unknown>): string {
  const main = display(result.mainFile)
  if (result.valid === true) return `Compilation succeeded: ${main}.`
  const diagnostics = records(result.diagnostics)
  const lines = [`Compilation failed: ${main}.`]
  if (typeof result.error === 'string' && result.error) lines.push(result.error)
  for (const diagnostic of diagnostics) {
    const location = record(diagnostic.location)
    const start = record(location?.start)
    const prefix = location
      ? `${display(location.file)}:${display(start?.line)}:${display(start?.column)}`
      : display(diagnostic.severity)
    lines.push(`- ${prefix}: ${display(diagnostic.message)}`)
    lines.push(...strings(diagnostic.hints).map((hint) => `  Hint: ${hint}`))
  }
  const count = number(result.diagnosticCount)
  if (count !== null && count > diagnostics.length) {
    lines.push(`${count - diagnostics.length} additional diagnostic(s) omitted.`)
  } else if (result.diagnosticsTruncated === true) {
    lines.push('Diagnostics were truncated.')
  }
  return lines.join('\n')
}

function renderEvaluation(result: Record<string, unknown>): string {
  if (result.valid !== true) return renderValidation(result)
  const lines = [
    `Typst evaluation succeeded against ${display(result.mainFile)}:`,
    renderReadableValue(result.value)
  ]
  const warnings = strings(result.warnings)
  if (warnings.length) lines.push('Warnings:', ...warnings.map((warning) => `- ${warning}`))
  return lines.join('\n')
}

function renderOutline(result: Record<string, unknown>): string {
  if (result.valid !== true) return renderValidation(result)
  const headings = records(result.headings)
  const lines = [`Outline for ${display(result.mainFile)} (${display(result.headingCount)} heading(s)):`]
  for (const heading of headings.slice(0, MAX_RENDERED_LIST_ITEMS)) {
    const location = record(heading.location)
    const start = record(location?.start)
    lines.push(
      `${'  '.repeat(Math.max(0, Number(heading.level ?? 1) - 1))}- ` +
      `${display(heading.title)} (${display(location?.file)}:${display(start?.line)})`
    )
  }
  if (headings.length > MAX_RENDERED_LIST_ITEMS) {
    lines.push(`${headings.length - MAX_RENDERED_LIST_ITEMS} additional heading(s) omitted from readable output.`)
  }
  if (result.headingsTruncated === true) lines.push('Outline truncated by the provider.')
  return lines.join('\n')
}

function renderTargets(result: Record<string, unknown>): string {
  if (result.valid !== true) return renderValidation(result)
  const targets = records(result.targets)
  const lines = [
    `Structural targets in ${display(result.sourceFile)} ` +
      `(${display(result.targetCount)} target(s)):`
  ]
  for (const target of targets.slice(0, MAX_RENDERED_LIST_ITEMS)) {
    const location = record(target.location)
    const start = record(location?.start)
    lines.push(
      `- ${display(target.kind)} at ${display(location?.file)}:` +
      `${display(start?.line)}:${display(start?.column)} — ${oneLine(target.preview)}`
    )
  }
  if (targets.length > MAX_RENDERED_LIST_ITEMS) {
    lines.push(`${targets.length - MAX_RENDERED_LIST_ITEMS} additional target(s) omitted from readable output.`)
  }
  if (result.targetsTruncated === true) lines.push('Target list truncated by the provider.')
  return lines.join('\n')
}

function renderSummary(result: Record<string, unknown>): string {
  if (result.valid !== true) return renderValidation(result)
  const pages = records(result.pages)
  const lines = [
    `Document compiled: ${display(result.mainFile)}; ${display(result.pageCount)} page(s).`,
    ...pages.slice(0, MAX_RENDERED_LIST_ITEMS).map((page) =>
      `- Page ${display(page.page)}: ${display(page.width)} × ${display(page.height)} pt`)
  ]
  if (pages.length > MAX_RENDERED_LIST_ITEMS) {
    lines.push(`${pages.length - MAX_RENDERED_LIST_ITEMS} additional page(s) omitted from readable output.`)
  }
  return lines.join('\n')
}

function renderOverview(result: Record<string, unknown>): string {
  if (result.valid !== true) return renderValidation(result)
  const pages = records(result.pages)
  const lines = [
    `Rendered ${display(result.returnedPageCount)} of ${display(result.totalPageCount)} page(s) ` +
      `from ${display(result.mainFile)} at ${display(result.ppi)} PPI.`
  ]
  for (const page of pages) {
    const pixels = record(page.imageSizePixels)
    lines.push(
      `- Page ${display(page.page)}: ${display(pixels?.width)}×${display(pixels?.height)} px`
    )
  }
  if (typeof result.nextStartPage === 'number') {
    lines.push(`More pages: continue at page ${result.nextStartPage}.`)
  }
  return lines.join('\n')
}

function renderPage(result: Record<string, unknown>): string {
  if (result.valid !== true) return renderValidation(result)
  const pixels = record(result.imageSizePixels)
  const points = record(result.pageSizePoints)
  return [
    `Rendered page ${display(result.page)} of ${display(result.mainFile)} at ${display(result.ppi)} PPI.`,
    `Image: ${display(pixels?.width)}×${display(pixels?.height)} px; ` +
      `page: ${display(points?.width)}×${display(points?.height)} pt.`
  ].join('\n')
}

function renderUnavailable(result: Record<string, unknown>, label: string): string {
  const identity = result.spec ?? result.path
  return `${label}${identity ? ` ${display(identity)}` : ''} unavailable: ` +
    `${display(result.error ?? 'no details returned')}`
}

function renderWarnings(
  warnings: Record<string, unknown>[],
  warningCount: unknown,
  truncated: unknown
): string[] {
  const total = number(warningCount)
  if (!warnings.length && (total === null || total === 0)) return []
  const lines = warnings.length
    ? ['Warnings:', ...warnings.map((warning) =>
        `- ${oneLine(warning.message ?? warning.code ?? renderReadableValue(warning))}`)]
    : ['Warnings were reported, but details were not returned.']
  if (truncated === true || (total !== null && total > warnings.length)) {
    lines.push(`${Math.max(0, (total ?? warnings.length) - warnings.length)} additional warning(s) omitted.`)
  }
  return lines
}

function renderPathGroup(label: string, value: unknown): string[] {
  const paths = strings(value)
  return paths.length
    ? [`${label}:`, ...renderListItems(paths, (path) => `- ${path}`, 'path')]
    : []
}

function renderListItems<T>(
  values: T[],
  render: (value: T) => string,
  label: string
): string[] {
  const rendered = values.slice(0, MAX_RENDERED_LIST_ITEMS).map(render)
  if (values.length > MAX_RENDERED_LIST_ITEMS) {
    rendered.push(
      `${values.length - MAX_RENDERED_LIST_ITEMS} additional ${label}(s) omitted from readable output.`
    )
  }
  return rendered
}

function renderValue(value: unknown, depth: number, state: RenderState): string {
  if (state.remaining <= 0) return markRenderTruncated(state)
  if (value === null || value === undefined) return consumeRenderText('none', state)
  if (typeof value === 'string') return consumeRenderText(value, state)
  if (typeof value === 'number' || typeof value === 'boolean') {
    return consumeRenderText(String(value), state)
  }
  if (depth >= MAX_RENDER_DEPTH) return consumeRenderText('[nested value omitted]', state)
  if (Array.isArray(value)) {
    if (!value.length) return consumeRenderText('(none)', state)
    if (state.seen.has(value)) return consumeRenderText('[circular value omitted]', state)
    state.seen.add(value)
    const lines: string[] = []
    const count = Math.min(value.length, MAX_RENDERED_LIST_ITEMS)
    for (let index = 0; index < count && state.remaining > 0; index++) {
      const rendered = renderValue(value[index], depth + 1, state)
      const line = `- ${indentContinuation(rendered, depth + 1)}`
      lines.push(line)
      consumeRenderOverhead(line, rendered, state)
    }
    if (value.length > count && state.remaining > 0) {
      lines.push(consumeRenderText(
        `${value.length - count} additional item(s) omitted from readable output.`,
        state
      ))
    }
    state.seen.delete(value)
    return lines.join('\n') || markRenderTruncated(state)
  }
  const valueRecord = record(value)
  if (!valueRecord) return consumeRenderText(String(value), state)
  if (state.seen.has(valueRecord)) return consumeRenderText('[circular value omitted]', state)
  state.seen.add(valueRecord)
  const entries = Object.entries(valueRecord)
  if (!entries.length) {
    state.seen.delete(valueRecord)
    return consumeRenderText('(none)', state)
  }
  const lines: string[] = []
  const count = Math.min(entries.length, MAX_RENDERED_LIST_ITEMS)
  for (let index = 0; index < count && state.remaining > 0; index++) {
    const [key, item] = entries[index]
    const rendered = renderValue(item, depth + 1, state)
    const line = `${humanize(key)}: ${indentContinuation(rendered, depth + 1)}`
    lines.push(line)
    consumeRenderOverhead(line, rendered, state)
  }
  if (entries.length > count && state.remaining > 0) {
    lines.push(consumeRenderText(
      `${entries.length - count} additional field(s) omitted from readable output.`,
      state
    ))
  }
  state.seen.delete(valueRecord)
  return lines.join('\n') || markRenderTruncated(state)
}

function renderBoundedValue(value: unknown): string {
  const state = createRenderState()
  const rendered = renderValue(value, 0, state)
  return state.truncated ? rendered + TRUNCATED_OUTPUT_NOTICE : rendered
}

function createRenderState(): RenderState {
  return {
    remaining: MAX_TYLINA_TOOL_TEXT_CODE_UNITS - TRUNCATED_OUTPUT_NOTICE.length,
    seen: new WeakSet(),
    truncated: false
  }
}

function consumeRenderText(value: string, state: RenderState): string {
  const limit = Math.min(MAX_RENDERED_VALUE_CODE_UNITS, state.remaining)
  if (value.length <= limit) {
    state.remaining -= value.length
    return value
  }
  state.truncated = true
  const suffix = '… [value truncated]'
  const rendered = limit > suffix.length
    ? `${sliceCodeUnits(value, limit - suffix.length)}${suffix}`
    : sliceCodeUnits(value, limit)
  state.remaining -= rendered.length
  return rendered
}

function consumeRenderOverhead(line: string, rendered: string, state: RenderState): void {
  state.remaining = Math.max(0, state.remaining - Math.max(1, line.length - rendered.length))
}

function markRenderTruncated(state: RenderState): string {
  state.truncated = true
  return '[additional value omitted]'
}

function indentContinuation(value: string, depth: number): string {
  if (!value.includes('\n')) return value
  const indent = '  '.repeat(Math.max(1, depth))
  return value.replaceAll('\n', `\n${indent}`)
}

function humanize(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replaceAll('_', ' ')
    .replace(/^./u, (first) => first.toUpperCase())
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(record).filter((item): item is Record<string, unknown> => item !== null)
    : []
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value ? value : fallback
}

function scalar(value: unknown): string {
  return value === null || value === undefined ? '?' : String(value)
}

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none'
  if (typeof value === 'boolean') return yesNo(value)
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  return renderReadableValue(value)
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no'
}

function oneLine(value: unknown): string {
  return boundedFragment(String(value ?? ''), 2_048).replace(/\s+/gu, ' ').trim()
}

function parseInvocationInput(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function boundedToolText(value: string): string {
  if (value.length <= MAX_TYLINA_TOOL_TEXT_CODE_UNITS) return value
  return sliceCodeUnits(
    value,
    MAX_TYLINA_TOOL_TEXT_CODE_UNITS - TRUNCATED_OUTPUT_NOTICE.length
  ) + TRUNCATED_OUTPUT_NOTICE
}

function boundedFragment(value: string, limit: number): string {
  if (value.length <= limit) return value
  const suffix = '… [truncated]'
  return sliceCodeUnits(value, Math.max(0, limit - suffix.length)) + suffix
}

function sliceCodeUnits(value: string, end: number): string {
  let safeEnd = Math.max(0, Math.min(value.length, end))
  const left = value.charCodeAt(safeEnd - 1)
  const right = value.charCodeAt(safeEnd)
  if (left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff) safeEnd--
  return value.slice(0, safeEnd)
}

function publicationMessage(
  write: Record<string, unknown> | null,
  saved: string,
  incomplete: string
): string {
  if (!write || write.saved === true) return saved
  const error = typeof write.persistenceError === 'string' && write.persistenceError
    ? ` ${boundedFragment(write.persistenceError, 2_048)}`
    : ''
  return `${incomplete} The workspace change was already applied; do not repeat the import.${error}`
}
