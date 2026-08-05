import { McpServer } from '@modelcontextprotocol/server'
import { DOCUMENT_NODE_KINDS } from '@tylina/document-intelligence'
import { z } from 'zod'

import { TYLINA_MCP_EXPORT_FORMATS } from '../../shared/tylina-mcp-control'
import type {
  TylinaMcpRenderOverviewResult,
  TylinaMcpRenderPageResult,
  TylinaMcpToolService
} from './tylina-mcp-tools'
import {
  DEFAULT_MCP_OVERVIEW_PAGE_COUNT,
  DEFAULT_MCP_OVERVIEW_PPI,
  DEFAULT_MCP_PAGE_PPI,
  MAX_MCP_OVERVIEW_PAGE_COUNT,
  MAX_MCP_OVERVIEW_PPI,
  MAX_MCP_PAGE_PPI,
  MIN_MCP_OVERVIEW_PPI,
  MIN_MCP_PAGE_PPI
} from './tylina-mcp-tools'
import {
  DEFAULT_MCP_TEMPLATE_LIMIT,
  MAX_MCP_TEMPLATE_DESTINATION_LENGTH,
  MAX_MCP_TEMPLATE_FILTER_LENGTH,
  MAX_MCP_TEMPLATE_LIMIT,
  MAX_MCP_TEMPLATE_QUERY_LENGTH,
  MAX_MCP_TEMPLATE_SPEC_LENGTH
} from './tylina-mcp-templates'
import {
  TEMPLATE_INSPECTION_SECTIONS
} from '../template-gallery/registry'

export const TYLINA_MCP_TOOLS = {
  workspaceInfo: 'tylina_workspace_info',
  toolRuntime: 'tylina_tool_runtime',
  setMainFile: 'tylina_set_main_file',
  exportDocument: 'tylina_export_document',
  listTemplates: 'tylina_list_templates',
  inspectTemplate: 'tylina_inspect_template',
  materializeTemplate: 'tylina_materialize_template',
  readSkillResource: 'tylina_read_skill_resource',
  validateDocument: 'tylina_validate_document',
  documentOutline: 'tylina_document_outline',
  semanticTargets: 'tylina_semantic_targets',
  renderSummary: 'tylina_render_summary',
  renderOverview: 'tylina_render_overview',
  renderPage: 'tylina_render_page'
} as const

export const TYLINA_MCP_TOOL_NAMES = Object.values(TYLINA_MCP_TOOLS)

export function createTylinaMcpServer({
  tools,
  version,
  coreSkillInstructions
}: {
  tools: TylinaMcpToolService
  version: string
  coreSkillInstructions: string
}): McpServer {
  const server = new McpServer(
    { name: 'tylina', version },
    {
      instructions: createTylinaMcpSessionInstructions(coreSkillInstructions)
    }
  )
  registerTool(
    server,
    TYLINA_MCP_TOOLS.workspaceInfo,
    'Inspect the current Tylina workspace, main document, and packaged resource roots.',
    () => tools.workspaceInfo()
  )
  server.registerTool(TYLINA_MCP_TOOLS.toolRuntime, {
    description:
      'Get Tylina\'s reusable uv command-line runtime for packaged Skill scripts. ' +
      'A working global uv is always preferred. If none exists, Tylina starts a bounded ' +
      'background installation and returns immediately. Use the returned absolute path ' +
      'and environment; do not install uv yourself.',
    inputSchema: z.object({
      retry: z.boolean()
        .default(false)
        .describe('Retry a previous failed background installation.')
    }),
    annotations: mutationAnnotations(
      'Resolve or prepare Tylina\'s shared command-line tool runtime.',
      false,
      true
    )
  }, async ({ retry }) => createStructuredResult(
    await tools.toolRuntime({ retry })
  ))
  server.registerTool(TYLINA_MCP_TOOLS.setMainFile, {
    description:
      'Compile a workspace-relative .typ file, then make it the current Tylina main file ' +
      'through the active editor workspace transaction. Invalid documents are rejected.',
    inputSchema: z.object({
      file: z.string()
        .min(1)
        .max(4_096)
        .describe('Canonical workspace-relative .typ file path.')
    }),
    annotations: mutationAnnotations(
      'Set the active Tylina main file after successful compilation.',
      false
    )
  }, async ({ file }) => createStructuredResult(
    await tools.setMainFile({ file })
  ))
  server.registerTool(TYLINA_MCP_TOOLS.exportDocument, {
    description:
      'Export the current main document through Tylina and Tinymist. PDF uses a ' +
      'workspace-relative .pdf destination file; PNG and SVG use a destination directory.',
    inputSchema: z.object({
      format: z.enum(TYLINA_MCP_EXPORT_FORMATS)
        .describe('Export format.'),
      destination: z.string()
        .min(1)
        .max(4_096)
        .describe('Canonical workspace-relative output file or directory.'),
      overwrite: z.boolean()
        .default(false)
        .describe('Allow replacing an existing destination.'),
      ppi: z.number()
        .int()
        .min(MIN_MCP_PAGE_PPI)
        .max(MAX_MCP_PAGE_PPI)
        .default(DEFAULT_MCP_PAGE_PPI)
        .describe('Raster export resolution in pixels per inch.')
    }),
    annotations: mutationAnnotations(
      'Export the current Tylina document to workspace files.',
      true
    )
  }, async ({ format, destination, overwrite, ppi }) => createStructuredResult(
    await tools.exportDocument({ format, destination, overwrite, ppi })
  ))
  server.registerTool(TYLINA_MCP_TOOLS.listTemplates, {
    description:
      'List a bounded page of current templates from Tylina\'s shared Template Registry, ' +
      'including official Typst Universe packages and bundled Tylina slide themes. ' +
      'This is the authoritative first discovery step when the user asks ' +
      'to find, choose, or use a template; use it before Web search or a package CLI. ' +
      'Optional filters inspect package metadata only.',
    inputSchema: z.object({
      query: z.string()
        .trim()
        .min(1)
        .max(MAX_MCP_TEMPLATE_QUERY_LENGTH)
        .optional()
        .describe('Case-insensitive package metadata search.'),
      category: z.string()
        .trim()
        .min(1)
        .max(MAX_MCP_TEMPLATE_FILTER_LENGTH)
        .optional()
        .describe('Exact case-insensitive Typst Universe category.'),
      discipline: z.string()
        .trim()
        .min(1)
        .max(MAX_MCP_TEMPLATE_FILTER_LENGTH)
        .optional()
        .describe('Exact case-insensitive Typst Universe discipline.'),
      offset: z.number().int().min(0).default(0)
        .describe('Zero-based offset within matching templates.'),
      limit: z.number().int().min(1).max(MAX_MCP_TEMPLATE_LIMIT)
        .default(DEFAULT_MCP_TEMPLATE_LIMIT)
        .describe('Maximum template records to return.')
    }),
    annotations: readOnlyAnnotations(
      'List current Tylina templates without modifying the workspace.',
      true
    )
  }, async ({ query, category, discipline, offset, limit }) => {
    const result = await tools.listTemplates({
      ...(query === undefined ? {} : { query }),
      ...(category === undefined ? {} : { category }),
      ...(discipline === undefined ? {} : { discipline }),
      offset,
      limit
    })
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result,
      ...(result.available ? {} : { isError: true })
    }
  })
  server.registerTool(TYLINA_MCP_TOOLS.inspectTemplate, {
    description:
      'Inspect one exact template spec selected from `tylina_list_templates`. ' +
      'Resolve the pinned package through Tylina/Tinymist, then return only the requested ' +
      'README or theme guide, typst.toml, entrypoint source, bounded file inventory, and/or ' +
      'preview image. Use this before choosing or applying a template; do not fetch repository ' +
      'HEAD as a substitute for the selected version.',
    inputSchema: z.object({
      spec: z.string()
        .trim()
        .min(1)
        .max(MAX_MCP_TEMPLATE_SPEC_LENGTH)
        .describe('Exact template spec returned by `tylina_list_templates`.'),
      include: z.array(z.enum(TEMPLATE_INSPECTION_SECTIONS))
        .min(1)
        .max(TEMPLATE_INSPECTION_SECTIONS.length)
        .default(['documentation', 'entrypoint'])
        .describe('Exact resources to inspect; request thumbnail only when visual comparison helps.')
    }),
    annotations: readOnlyAnnotations(
      'Inspect one exact Tylina template without modifying the workspace.',
      true
    )
  }, async ({ spec, include }) => createTemplateInspectionResult(
    await tools.inspectTemplate({ spec, include })
  ))
  server.registerTool(TYLINA_MCP_TOOLS.materializeTemplate, {
    description:
      'Materialize one exact template selected and inspected through Tylina into the current ' +
      'workspace. Without a destination, Tylina uses the workspace root when no existing path ' +
      'differs; otherwise it isolates the complete template under a conflict-free ' +
      '`themes/` or `templates/` directory. Existing different files are never overwritten. ' +
      'Use the returned entrypoint and file lists before authoring or switching main.',
    inputSchema: z.object({
      spec: z.string()
        .trim()
        .min(1)
        .max(MAX_MCP_TEMPLATE_SPEC_LENGTH)
        .describe('Exact template spec returned by `tylina_list_templates`.'),
      destination: z.string()
        .trim()
        .min(1)
        .max(MAX_MCP_TEMPLATE_DESTINATION_LENGTH)
        .optional()
        .describe(
          'Optional portable workspace-relative directory. Omit for conflict-safe automatic placement.'
        )
    }),
    annotations: mutationAnnotations(
      'Copy an exact template into the current Tylina workspace.',
      false,
      true
    )
  }, async ({ spec, destination }) => {
    const result = await tools.materializeTemplate({
      spec,
      ...(destination === undefined ? {} : { destination })
    })
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      structuredContent: result,
      ...(result.available ? {} : { isError: true })
    }
  })
  server.registerTool(TYLINA_MCP_TOOLS.readSkillResource, {
    description:
      'Read one bounded UTF-8 text resource from Tylina\'s packaged Skills catalog. ' +
      'Use portable resource paths supplied by the selected bundled Skill. Packaged Typst ' +
      'and Touying documentation collections are discoverable from `_shared/docs/index.json`.',
    inputSchema: z.object({
      path: z.string()
        .min(1)
        .max(4_096)
        .describe('Portable path relative to the packaged Skills root.')
    }),
    annotations: readOnlyAnnotations(
      'Read one trusted packaged Skill text resource.'
    )
  }, async ({ path }) => {
    const result = await tools.readSkillResource({ path })
    if (!result.available) {
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify(result)
        }],
        structuredContent: result
      }
    }
    const { content, ...metadata } = result
    return {
      content: [{
        type: 'text' as const,
        text: content
      }],
      structuredContent: metadata
    }
  })
  registerTool(
    server,
    TYLINA_MCP_TOOLS.validateDocument,
    'Compile the current main Typst document and return bounded structured diagnostics. ' +
      'A valid result is the required completion receipt after a Typst source edit; an ' +
      'invalid result is a failed tool call. Diagnostic file paths are workspace-relative ' +
      'and line/column positions are one-based.',
    () => tools.validateDocument()
  )
  registerTool(
    server,
    TYLINA_MCP_TOOLS.documentOutline,
    'Read the persisted main Typst source heading outline from provider-derived AST metadata. ' +
      'Titles and one-based source locations are bounded; the tool never parses previews.',
    () => tools.documentOutline()
  )
  server.registerTool(TYLINA_MCP_TOOLS.semanticTargets, {
    description:
      'List bounded provider-backed structural targets in one persisted Typst source. ' +
      'The optional path is workspace-relative. Previews are untrusted source content.',
    inputSchema: z.object({
      file: z.string()
        .min(1)
        .max(4_096)
        .optional()
        .describe('Workspace-relative .typ file; defaults to the main file.'),
      kinds: z.array(z.enum(DOCUMENT_NODE_KINDS))
        .max(DOCUMENT_NODE_KINDS.length)
        .optional()
        .describe('Provider node kinds to include; defaults to structural kinds.')
    }),
    annotations: readOnlyAnnotations(
      'Inspect provider-backed targets in one persisted Typst source.'
    )
  }, async ({ file, kinds }) => {
    const result = await tools.semanticTargets({
      ...(file === undefined ? {} : { file }),
      ...(kinds === undefined ? {} : { kinds })
    })
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result
    }
  })
  registerTool(
    server,
    TYLINA_MCP_TOOLS.renderSummary,
    'Compile the current main Typst document and return page count and page sizes.',
    () => tools.renderSummary()
  )
  server.registerTool(TYLINA_MCP_TOOLS.renderOverview, {
    description:
      'Render a bounded run of persisted Typst pages as low-resolution PNG images. ' +
      'Use it to locate pages before requesting one page at a higher PPI.',
    inputSchema: z.object({
      startPage: z.number().int().min(1).default(1)
        .describe('One-based first page number.'),
      pageCount: z.number().int().min(1).max(MAX_MCP_OVERVIEW_PAGE_COUNT)
        .default(DEFAULT_MCP_OVERVIEW_PAGE_COUNT)
        .describe('Maximum consecutive pages to return.'),
      ppi: z.number().int().min(MIN_MCP_OVERVIEW_PPI).max(MAX_MCP_OVERVIEW_PPI)
        .default(DEFAULT_MCP_OVERVIEW_PPI)
        .describe('Low-resolution overview PPI.')
    }),
    annotations: readOnlyAnnotations(
      'Render a bounded persisted Typst page overview for visual inspection.'
    )
  }, async ({ startPage, pageCount, ppi }) => createRenderedOverviewResult(
    await tools.renderOverview({ startPage, pageCount, ppi })
  ))
  server.registerTool(TYLINA_MCP_TOOLS.renderPage, {
    description:
      'Render one page of the current main Typst document as an inspectable PNG at an exact PPI. ' +
      'The response already contains the image; inspect it before another render, and call again ' +
      'only after source or PPI changes.',
    inputSchema: z.object({
      page: z.number().int().min(1).describe('One-based page number.'),
      ppi: z.number()
        .int()
        .min(MIN_MCP_PAGE_PPI)
        .max(MAX_MCP_PAGE_PPI)
        .default(DEFAULT_MCP_PAGE_PPI)
        .describe('PNG resolution in pixels per inch.')
    }),
    annotations: readOnlyAnnotations(
      'Render one persisted Typst page as a PNG for visual inspection.'
    )
  }, async ({ page, ppi }) => createRenderedPageResult(
    await tools.renderPage({ page, ppi })
  ))
  return server
}

export function createTylinaMcpSessionInstructions(
  coreSkillInstructions: string
): string {
  return [
    [
      'This is Tylina session context, not a user message.',
      'Apply the following session-scoped Typst authoring contract throughout this ACP',
      'session; do not ask Tylina to repeat it in every prompt.'
    ].join(' '),
    [
      'Use Tylina tools to inspect and verify the current document, switch the active main',
      'file only after real compilation succeeds, export through Tylina, and progressively',
      'read selected domain Skill resources. Document tools read the latest persisted',
      'workspace files and query the live current main file.'
    ].join(' '),
    [
      'For an explicit template request without an existing selected scaffold, call',
      '`tylina_list_templates` before Web search, a package CLI, or hand-written styling.',
      'Inspect shortlisted exact specs with `tylina_inspect_template` before choosing one.',
      'When the chosen template is not already present, copy its exact resolved files into',
      'the current workspace with `tylina_materialize_template`; do not stop merely because',
      'the inspection tool is read-only or transcribe a template by hand.',
      'After changing Typst source, do not finish until `tylina_validate_document` reports',
      '`valid: true` for the current source; structured compile failures are blocking.'
    ].join(' '),
    coreSkillInstructions.trim()
  ].join('\n\n')
}

function registerTool(
  server: McpServer,
  name: string,
  description: string,
  execute: () => Promise<object>
): void {
  server.registerTool(name, {
    description,
    inputSchema: z.object({}),
    annotations: readOnlyAnnotations(description)
  }, async () => {
    const result = await execute()
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result,
      ...(isInvalidToolResult(result) ? { isError: true } : {})
    }
  })
}

function createStructuredResult(result: object) {
  return {
    content: [{
      type: 'text' as const,
      text: JSON.stringify(result)
    }],
    structuredContent: result
  }
}

function createRenderedOverviewResult(result: TylinaMcpRenderOverviewResult) {
  if (!result.valid) {
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result,
      isError: true
    }
  }
  const pages = result.pages.map(({ pngBase64: _, ...metadata }) => metadata)
  const metadata = { ...result, pages }
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(metadata)
      },
      ...result.pages.map((page) => ({
        type: 'image' as const,
        data: page.pngBase64,
        mimeType: 'image/png' as const
      }))
    ],
    structuredContent: metadata
  }
}

function createRenderedPageResult(result: TylinaMcpRenderPageResult) {
  if (!result.valid) {
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result,
      isError: true
    }
  }
  const { pngBase64, ...metadata } = result
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(metadata)
      },
      {
        type: 'image' as const,
        data: pngBase64,
        mimeType: 'image/png'
      }
    ],
    structuredContent: metadata
  }
}

function createTemplateInspectionResult(
  result: Awaited<ReturnType<TylinaMcpToolService['inspectTemplate']>>
) {
  if (!result.available) {
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result,
      isError: true
    }
  }
  const thumbnail = result.thumbnail
  const metadata = thumbnail
    ? { ...result, thumbnail: withoutBase64(thumbnail) }
    : result
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(metadata)
      },
      ...(thumbnail
        ? [{
            type: 'image' as const,
            data: thumbnail.base64,
            mimeType: thumbnail.mimeType
          }]
        : [])
    ],
    structuredContent: metadata
  }
}

function withoutBase64<T extends { base64: string }>(value: T): Omit<T, 'base64'> {
  const { base64: _, ...metadata } = value
  return metadata
}

function isInvalidToolResult(result: object): boolean {
  return 'valid' in result && result.valid === false
}

function readOnlyAnnotations(title: string, openWorldHint = false) {
  return {
    title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint
  }
}

function mutationAnnotations(
  title: string,
  destructiveHint: boolean,
  openWorldHint = false,
  idempotentHint = true
) {
  return {
    title,
    readOnlyHint: false,
    destructiveHint,
    idempotentHint,
    openWorldHint
  }
}
