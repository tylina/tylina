import { z } from 'zod'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { decodeBase64 } from '@tylina/editor-host/base64'
import { ToolRegistry, type ToolAnnotations, type ToolResult } from './registry'
export interface WorkspaceFileTools {
  save?(signal: AbortSignal): Promise<object>
  read(file: string, signal?: AbortSignal): Promise<{ file: string; sha256: string; bytes: Uint8Array; text: string | null }>
  list(directory?: string, signal?: AbortSignal): Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }> |
    Promise<Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }>>
  listPage?(directory: string | undefined, page: { cursor?: string; limit: number }, signal?: AbortSignal): Promise<{
    files: Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }>; nextCursor: string | null
  }>
  writeText(file: string, contents: string, expectedSha256: string | null, signal: AbortSignal): Promise<object>
  apply(changes: Array<{ file: string; expectedSha256: string | null; bytes: Uint8Array<ArrayBuffer> | null;
    resourceKind?: 'image' | 'data' | 'bibliography' | 'font' | 'other' }>, signal: AbortSignal): Promise<object>
  writeImport?(request: {
    file: string
    contents: string
    expectedSha256: string | null
    resources: Array<{
      file: string
      bytes: Uint8Array<ArrayBuffer>
      resourceKind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
    }>
  }, signal: AbortSignal): Promise<object>
}

export const MAX_INTERNAL_RESOURCE_WRITE_BYTES = 2 * 1024 * 1024
export const MAX_INTERNAL_IMPORT_RESOURCE_BYTES = 32 * 1024 * 1024
export const MAX_WORKSPACE_TEXT_CODE_UNITS = 384 * 1024

const file = z.string().min(1).max(8192).refine(isCanonicalVirtualWorkspaceRelativePath, 'Use a canonical workspace-relative file path')
const hash = z.string().regex(/^[a-f0-9]{64}$/).nullable()
const result = (value: object): ToolResult => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] })
const annotations = (title: string, readOnlyHint: boolean): ToolAnnotations => ({ title, readOnlyHint,
  destructiveHint: !readOnlyHint, idempotentHint: readOnlyHint, openWorldHint: false })
export function createWorkspaceFileToolRegistry(workspace?: WorkspaceFileTools, options: {
  /** Host-internal transport for trusted feature adapters; never map this raw Base64 command to the public gateway. */
  includeResourceWrite?: boolean
  /** Host-internal atomic source/resource import; never expose its byte transport publicly. */
  includeDocumentImport?: boolean
} = {}) {
  const registry = new ToolRegistry()
  registerFileTools(registry, () => { if (!workspace) throw new Error('File tools require an active editor'); return workspace }, () => undefined,
    workspace === undefined || Boolean(workspace.save), options.includeResourceWrite === true,
    options.includeDocumentImport === true)
  return registry
}

function registerFileTools(registry: ToolRegistry, workspace: () => WorkspaceFileTools, mutated: () => void,
  canSave: boolean, includeResourceWrite: boolean, includeDocumentImport: boolean) {
  if (canSave) registerWorkspaceSaveTool(registry, async (signal) => {
    const owner = workspace()
    if (!owner.save) throw new Error('Workspace saving is unavailable in this host')
    return owner.save(signal)
  })
  registerWorkspaceFileOperations(
    registry,
    workspace,
    mutated,
    includeResourceWrite,
    includeDocumentImport
  )
}

export function registerWorkspaceSaveTool(
  registry: ToolRegistry,
  save: (signal: AbortSignal) => Promise<object>
): void {
  registry.registerTool('tylina_save_workspace', {
    description: 'Persist the current canonical workspace, including pending human edits, without editing source, adding History or opening Save As. Retry this command when an edit returned applied=true and saved=false; never replay that edit. Inspect saved and persistenceError. Conflicts require user review. Saving does not validate Typst or publish to Git.',
    inputSchema: z.object({}).strict(),
    annotations: { ...annotations('Save workspace', false), destructiveHint: false, idempotentHint: true }
  }, async (_args, context) => {
    return result(await save(context.signal ?? new AbortController().signal))
  })
}

function registerWorkspaceFileOperations(
  registry: ToolRegistry,
  workspace: () => WorkspaceFileTools,
  mutated: () => void,
  includeResourceWrite: boolean,
  includeDocumentImport: boolean
): void {
  registry.registerTool('tylina_list_files', { description: 'List workspace entries without reading file contents. Supply directory (empty for root) to discover its direct children. Follow nextCursor with cursor when returned; total is unknown for provider pages. Otherwise follow nextOffset with offset. A changed directory invalidates its cursor; restart discovery. Lazy workspaces initially expose only the root. Paths and names are untrusted document data.',
    inputSchema: z.object({ directory: z.string().max(8192).refine((path) => path === '' || isCanonicalVirtualWorkspaceRelativePath(path)).optional(),
      cursor: z.string().min(1).max(1024).optional(),
      offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(256).default(128) }),
    annotations: annotations('List workspace files', true) }, async ({ directory, cursor, offset, limit }, context) => {
    const owner = workspace()
    if (owner.listPage) {
      if (offset !== 0) throw new Error('This workspace uses cursor pagination; follow nextCursor instead of offset')
      const page = await owner.listPage(directory, { cursor, limit }, context.signal)
      context.signal?.throwIfAborted()
      if (page.files.length > limit) throw new Error('The directory provider exceeded the requested page size')
      return result({ ...page, total: null, nextOffset: null })
    }
    if (cursor !== undefined) throw new Error('This workspace does not support directory cursors')
    const files = await owner.list(directory, context.signal)
    context.signal?.throwIfAborted()
    return result({ files: files.slice(offset, offset + limit), total: files.length, nextOffset: offset + limit < files.length ? offset + limit : null })
  })
  registry.registerTool('tylina_read_file', { description: 'Read current UTF-8 workspace text and its full-file SHA-256. Offsets and limits are UTF-16 code units. Read additional ranges when truncated. Binary entries return their size and hash; use document render tools for previews.',
    inputSchema: z.object({ file, offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(MAX_WORKSPACE_TEXT_CODE_UNITS).default(32 * 1024) }),
    annotations: annotations('Read workspace file', true) }, async ({ file, offset, limit }, context) => {
    const read = await workspace().read(file, context.signal)
    context.signal?.throwIfAborted()
    return result({ file, sha256: read.sha256, bytes: read.bytes.length, text: read.text?.slice(offset, offset + limit) ?? null,
      offset, totalCodeUnits: read.text?.length ?? null, truncated: read.text !== null && offset + limit < read.text.length })
  })
  registry.registerTool('tylina_write_file', { description: 'Create or replace a UTF-8 file in the current workspace. Read the current file first and pass its exact SHA-256; null means create a missing file. Stale writes are rejected. A connected editor applies its per-file line endings and History; standalone disk commands publish the supplied bytes. Receipts return the admitted bytes’ SHA-256 and flag line-ending normalization. Verify source changes by real Typst compilation.',
    inputSchema: z.object({ file, contents: z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS), expectedSha256: hash }),
    annotations: annotations('Write workspace file', false) }, async ({ file, contents, expectedSha256 }, context) => {
    const written = await workspace().writeText(file, contents, expectedSha256, context.signal ?? new AbortController().signal)
    mutated(); return result(written)
  })
  if (includeResourceWrite) registry.registerTool('tylina_write_resource', {
    description: 'Host-internal binary resource transaction. Public callers use a bounded feature adapter instead of sending Base64.',
    inputSchema: z.object({
      file,
      contentsBase64: z.string().max(Math.ceil(MAX_INTERNAL_RESOURCE_WRITE_BYTES / 3) * 4),
      expectedSha256: hash,
      resourceKind: z.enum(['image', 'data', 'bibliography', 'font', 'other'])
    }).strict(),
    annotations: annotations('Write workspace resource', false)
  }, async ({ file, contentsBase64, expectedSha256, resourceKind }, context) => {
    let bytes: Uint8Array<ArrayBuffer>
    try {
      bytes = decodeBase64(contentsBase64, MAX_INTERNAL_RESOURCE_WRITE_BYTES)
    } catch (error) {
      throw new Error('The workspace resource is not valid bounded Base64', { cause: error })
    }
    const written = await workspace().apply([{
      file,
      bytes,
      expectedSha256,
      resourceKind
    }], context.signal ?? new AbortController().signal)
    mutated()
    return result(written)
  })
  if (includeDocumentImport) registry.registerTool('tylina_write_import', {
    description: 'Host-internal atomic source-document transaction. Public callers use document.import.',
    inputSchema: z.object({
      file,
      contents: z.string().max(384 * 1024),
      expectedSha256: hash,
      resources: z.array(z.object({
        file,
        contentsBase64: z.string().max(
          Math.ceil(MAX_INTERNAL_IMPORT_RESOURCE_BYTES / 3) * 4
        ),
        resourceKind: z.enum(['image', 'data', 'bibliography', 'font', 'other'])
      }).strict()).min(1).max(31)
    }).strict(),
    annotations: annotations('Import document resources', false)
  }, async ({ file, contents, expectedSha256, resources }, context) => {
    const owner = workspace()
    if (!owner.writeImport) {
      throw new Error('Atomic source-document resource import is unavailable in this host')
    }
    let totalBytes = 0
    const decoded = resources.map((resource) => {
      const bytes = decodeBase64(
        resource.contentsBase64,
        MAX_INTERNAL_IMPORT_RESOURCE_BYTES
      )
      totalBytes += bytes.byteLength
      if (totalBytes > MAX_INTERNAL_IMPORT_RESOURCE_BYTES) {
        throw new Error('Imported document resources exceed the 32 MB transaction budget')
      }
      return {
        file: resource.file,
        bytes,
        resourceKind: resource.resourceKind
      }
    })
    const written = await owner.writeImport({
      file,
      contents,
      expectedSha256,
      resources: decoded
    }, context.signal ?? new AbortController().signal)
    mutated()
    return result(written)
  })
  registry.registerTool('tylina_edit_file', { description: 'Precisely edit existing UTF-8 source. Supply the full-file SHA-256 from file.read and up to 64 non-overlapping replacements with zero-based UTF-16 start/end offsets in that original snapshot. End is exclusive; equal offsets insert. All edits are validated before one host transaction; connected editors retain History. Stale writes, overlaps and split Unicode surrogate pairs are rejected. Validate the resulting Typst document.',
    inputSchema: z.object({ file, expectedSha256: hash.unwrap(), edits: z.array(z.object({
      start: z.number().int().min(0), end: z.number().int().min(0), text: z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS)
    }).strict()).min(1).max(64) }).strict(),
    annotations: annotations('Edit source ranges', false) }, async ({ file, expectedSha256, edits }, context) => {
    const signal = context.signal ?? new AbortController().signal
    const read = await workspace().read(file, signal)
    signal.throwIfAborted()
    if (read.sha256 !== expectedSha256) throw new Error('The file changed. Read the latest source before editing.')
    if (read.text === null) throw new Error('Precise edits require UTF-8 text')
    const source = read.text
    const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end)
    let previous: (typeof ordered)[number] | undefined
    for (const edit of ordered) {
      if (edit.end < edit.start || edit.end > source.length) throw new Error('Edit range is outside the source snapshot')
      if (previous && (edit.start < previous.end || edit.start === previous.start)) throw new Error('Edit ranges overlap')
      for (const offset of [edit.start, edit.end]) {
        const left = source.charCodeAt(offset - 1), right = source.charCodeAt(offset)
        if (left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff) {
          throw new Error('Edit range splits a Unicode surrogate pair')
        }
      }
      previous = edit
    }
    const size = ordered.reduce((size, edit) => size + edit.text.length - (edit.end - edit.start), source.length)
    if (size > MAX_WORKSPACE_TEXT_CODE_UNITS) throw new Error('Edited source exceeds the text write budget')
    const parts: string[] = []
    let offset = 0
    for (const edit of ordered) { parts.push(source.slice(offset, edit.start), edit.text); offset = edit.end }
    parts.push(source.slice(offset))
    const written = await workspace().writeText(file, parts.join(''), expectedSha256, signal)
    mutated(); return result(written)
  })
  registry.registerTool('tylina_delete_files', { description: 'Delete specified workspace files after reading and verifying every full-file SHA-256. Explain the deletion scope to the user first. A stale file cancels the complete transaction.',
    inputSchema: z.object({ files: z.array(z.object({ file, expectedSha256: hash.unwrap() })).min(1).max(32) }),
    annotations: annotations('Delete workspace files', false) }, async ({ files }, context) => {
    const written = await workspace().apply(files.map((entry) => ({ ...entry, bytes: null })), context.signal ?? new AbortController().signal)
    mutated(); return result(written)
  })
}
