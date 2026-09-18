import { z } from 'zod'

import { decodeBase64 } from '@tylina/editor-host/base64'
import type {
  WorkspaceFileCommandHandler
} from '@tylina/editor-host/workspace-file-commands'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export interface WorkspaceFileTools {
  save?(signal: AbortSignal): Promise<Record<string, unknown>>
  read(file: string, signal?: AbortSignal): Promise<{
    file: string
    version: string
    bytes: Uint8Array
    text: string | null
  }>
  list(directory?: string, signal?: AbortSignal):
    | Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }>
    | Promise<Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }>>
  listPage?(
    directory: string | undefined,
    page: { cursor?: string; limit: number },
    signal?: AbortSignal
  ): Promise<{
    files: Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }>
    nextCursor: string | null
  }>
  writeText(
    file: string,
    contents: string,
    expectedVersion: string | null,
    signal: AbortSignal,
    expectedSourceRevision?: number
  ): Promise<Record<string, unknown>>
  apply(changes: Array<{
    file: string
    expectedVersion: string | null
    bytes: Uint8Array<ArrayBuffer> | null
    resourceKind?: 'image' | 'data' | 'bibliography' | 'font' | 'other'
  }>, signal: AbortSignal, expectedSourceRevision?: number): Promise<Record<string, unknown>>
  writeImport?(request: {
    file: string
    contents: string
    expectedVersion: string | null
    resources: Array<{
      file: string
      bytes: Uint8Array<ArrayBuffer>
      resourceKind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
    }>
  }, signal: AbortSignal, expectedSourceRevision?: number): Promise<Record<string, unknown>>
}

export const MAX_INTERNAL_RESOURCE_WRITE_BYTES = 2 * 1024 * 1024
export const MAX_INTERNAL_IMPORT_RESOURCE_BYTES = 32 * 1024 * 1024
export const MAX_WORKSPACE_TEXT_CODE_UNITS = 384 * 1024

const file = z.string().min(1).max(8192)
  .refine(
    isCanonicalVirtualWorkspaceRelativePath,
    'Use a canonical workspace-relative file path'
  )
const version = z.string().min(1).max(256).nullable()
const empty = z.object({}).strict()
const list = z.object({
  directory: z.string().max(8192).refine((path) =>
    path === '' || isCanonicalVirtualWorkspaceRelativePath(path)
  ).optional(),
  cursor: z.string().min(1).max(1024).optional(),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(256).default(128)
}).strict()
const read = z.object({
  file,
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(MAX_WORKSPACE_TEXT_CODE_UNITS)
    .default(32 * 1024)
}).strict()
const write = z.object({
  file,
  contents: z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS),
  expectedVersion: version
}).strict()
const edit = z.object({
  file,
  expectedVersion: version.unwrap(),
  edits: z.array(z.object({
    start: z.number().int().min(0),
    end: z.number().int().min(0),
    text: z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS)
  }).strict()).min(1).max(64)
}).strict()
const remove = z.object({
  files: z.array(z.object({
    file,
    expectedVersion: version.unwrap()
  }).strict()).min(1).max(32)
}).strict()
const writeResource = z.object({
  file,
  contentsBase64: z.string().max(
    Math.ceil(MAX_INTERNAL_RESOURCE_WRITE_BYTES / 3) * 4
  ),
  expectedVersion: version,
  resourceKind: z.enum(['image', 'data', 'bibliography', 'font', 'other'])
}).strict()
const writeImport = z.object({
  file,
  contents: z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS),
  expectedVersion: version,
  resources: z.array(z.object({
    file,
    contentsBase64: z.string().max(
      Math.ceil(MAX_INTERNAL_IMPORT_RESOURCE_BYTES / 3) * 4
    ),
    resourceKind: z.enum(['image', 'data', 'bibliography', 'font', 'other'])
  }).strict()).min(1).max(31)
}).strict()

/**
 * Execute the editor's private file transaction protocol. Agent-facing file
 * tools adapt this owner to their host's ordinary read/edit/write interface;
 * this function never registers a second set of MCP or function tools.
 */
export function createWorkspaceFileCommandHandler(
  workspace: WorkspaceFileTools,
  options: {
    includeResourceWrite?: boolean
    includeDocumentImport?: boolean
  } = {}
): WorkspaceFileCommandHandler {
  return async (request, requestSignal) => {
    const signal = requestSignal ?? new AbortController().signal
    signal.throwIfAborted()

    switch (request.operation) {
      case 'save': {
        empty.parse(request.args)
        if (!workspace.save) {
          throw new Error('Workspace saving is unavailable in this host')
        }
        return workspace.save(signal)
      }
      case 'list': {
        const { directory, cursor, offset, limit } = list.parse(request.args)
        if (workspace.listPage) {
          if (offset !== 0) {
            throw new Error(
              'This workspace uses cursor pagination; follow nextCursor instead of offset'
            )
          }
          const page = await workspace.listPage(
            directory,
            { ...(cursor === undefined ? {} : { cursor }), limit },
            signal
          )
          signal.throwIfAborted()
          if (page.files.length > limit) {
            throw new Error('The directory provider exceeded the requested page size')
          }
          return { ...page, total: null, nextOffset: null }
        }
        if (cursor !== undefined) {
          throw new Error('This workspace does not support directory cursors')
        }
        const files = await workspace.list(directory, signal)
        signal.throwIfAborted()
        return {
          files: files.slice(offset, offset + limit),
          total: files.length,
          nextOffset: offset + limit < files.length ? offset + limit : null
        }
      }
      case 'read': {
        const input = read.parse(request.args)
        const result = await workspace.read(input.file, signal)
        signal.throwIfAborted()
        return {
          file: input.file,
          version: result.version,
          bytes: result.bytes.length,
          text: result.text?.slice(input.offset, input.offset + input.limit) ?? null,
          offset: input.offset,
          totalCodeUnits: result.text?.length ?? null,
          truncated: result.text !== null && input.offset + input.limit < result.text.length
        }
      }
      case 'write': {
        const input = write.parse(request.args)
        const args = [
          input.file,
          input.contents,
          input.expectedVersion,
          signal
        ] as const
        return request.expectedSourceRevision === undefined
          ? workspace.writeText(...args)
          : workspace.writeText(...args, request.expectedSourceRevision)
      }
      case 'edit': {
        const input = edit.parse(request.args)
        const current = await workspace.read(input.file, signal)
        signal.throwIfAborted()
        if (current.version !== input.expectedVersion) {
          throw new Error('The file changed. Read the latest source before editing.')
        }
        if (current.text === null) throw new Error('Precise edits require UTF-8 text')
        const contents = applyTextEdits(current.text, input.edits)
        const args = [
          input.file,
          contents,
          input.expectedVersion,
          signal
        ] as const
        return request.expectedSourceRevision === undefined
          ? workspace.writeText(...args)
          : workspace.writeText(...args, request.expectedSourceRevision)
      }
      case 'remove': {
        const input = remove.parse(request.args)
        const changes = input.files.map((entry) => ({
          file: entry.file,
          expectedVersion: entry.expectedVersion,
          bytes: null
        }))
        return request.expectedSourceRevision === undefined
          ? workspace.apply(changes, signal)
          : workspace.apply(changes, signal, request.expectedSourceRevision)
      }
      case 'write-resource': {
        if (!options.includeResourceWrite) {
          throw new Error('Workspace resource publication is unavailable in this host')
        }
        const input = writeResource.parse(request.args)
        let bytes: Uint8Array<ArrayBuffer>
        try {
          bytes = decodeBase64(
            input.contentsBase64,
            MAX_INTERNAL_RESOURCE_WRITE_BYTES
          )
        } catch (error) {
          throw new Error(
            'The workspace resource is not valid bounded Base64',
            { cause: error }
          )
        }
        const changes = [{
          file: input.file,
          bytes,
          expectedVersion: input.expectedVersion,
          resourceKind: input.resourceKind
        }]
        return request.expectedSourceRevision === undefined
          ? workspace.apply(changes, signal)
          : workspace.apply(changes, signal, request.expectedSourceRevision)
      }
      case 'write-import': {
        if (!options.includeDocumentImport || !workspace.writeImport) {
          throw new Error(
            'Atomic source-document resource import is unavailable in this host'
          )
        }
        const input = writeImport.parse(request.args)
        let totalBytes = 0
        const resources = input.resources.map((resource) => {
          const bytes = decodeBase64(
            resource.contentsBase64,
            MAX_INTERNAL_IMPORT_RESOURCE_BYTES
          )
          totalBytes += bytes.byteLength
          if (totalBytes > MAX_INTERNAL_IMPORT_RESOURCE_BYTES) {
            throw new Error(
              'Imported document resources exceed the 32 MB transaction budget'
            )
          }
          return {
            file: resource.file,
            bytes,
            resourceKind: resource.resourceKind
          }
        })
        const imported = {
          file: input.file,
          contents: input.contents,
          expectedVersion: input.expectedVersion,
          resources
        }
        return request.expectedSourceRevision === undefined
          ? workspace.writeImport(imported, signal)
          : workspace.writeImport(
              imported,
              signal,
              request.expectedSourceRevision
            )
      }
    }
  }
}

function applyTextEdits(
  source: string,
  edits: Array<{ start: number; end: number; text: string }>
): string {
  const ordered = [...edits].sort((left, right) =>
    left.start - right.start || left.end - right.end
  )
  let previous: (typeof ordered)[number] | undefined
  for (const edit of ordered) {
    if (edit.end < edit.start || edit.end > source.length) {
      throw new Error('Edit range is outside the source snapshot')
    }
    if (previous &&
      (edit.start < previous.end || edit.start === previous.start)) {
      throw new Error('Edit ranges overlap')
    }
    for (const offset of [edit.start, edit.end]) {
      const left = source.charCodeAt(offset - 1)
      const right = source.charCodeAt(offset)
      if (left >= 0xd800 && left <= 0xdbff &&
        right >= 0xdc00 && right <= 0xdfff) {
        throw new Error('Edit range splits a Unicode surrogate pair')
      }
    }
    previous = edit
  }
  const size = ordered.reduce(
    (total, edit) => total + edit.text.length - (edit.end - edit.start),
    source.length
  )
  if (size > MAX_WORKSPACE_TEXT_CODE_UNITS) {
    throw new Error('Edited source exceeds the text write budget')
  }
  const parts: string[] = []
  let offset = 0
  for (const edit of ordered) {
    parts.push(source.slice(offset, edit.start), edit.text)
    offset = edit.end
  }
  parts.push(source.slice(offset))
  return parts.join('')
}
