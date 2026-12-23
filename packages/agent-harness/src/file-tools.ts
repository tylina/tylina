import { z } from 'zod'
import { ToolRegistry, type ToolInvocationContext, type ToolResult } from '@tylina/agent-tools/registry'
import { toTylinaMcpPublicationReceipt } from '@tylina/agent-tools/file-command-gateway'
import { MAX_WORKSPACE_TEXT_CODE_UNITS } from '@tylina/agent-tools/files'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'
export interface AgentCompileAdmission {
  compileCheck: 'passed' | 'unavailable-no-main'
  expectedSourceRevision?: number
}

const filePath = z.string().min(1).max(8192)
const text = z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS)
const MAX_READ_LINES = 2_000
const MAX_READ_LINE_CODE_UNITS = 2_000
const MAX_READ_BODY_BYTES = 50 * 1024
const MAX_DIRECTORY_PAGE_ITEMS = 128
const MAX_DIRECTORY_OUTPUT_CHARACTERS = 50 * 1024
const receipt = (value: object, message: string): ToolResult => ({ structuredContent: value,
  content: [{ type: 'text', text: message }] })
const annotations = (title: string, readOnlyHint: boolean) => ({ title, readOnlyHint,
  destructiveHint: !readOnlyHint, idempotentHint: readOnlyHint, openWorldHint: false })

export interface FileMutationValidation {
  validateMutation?(request: {
    filePath: string
    content: string | null
  }, signal?: AbortSignal): Promise<AgentCompileAdmission>
}

type CompileCheck = 'passed' | 'skipped-explicitly' | 'unavailable-no-main'
interface MutationPreflight {
  compileCheck: CompileCheck | null
  expectedSourceRevision?: number
}

/** Built-in harness file tools: familiar text operations over the editor's canonical owner. */
export function registerCanonicalFileTools(
  registry: ToolRegistry,
  command: WorkspaceFileCommandHandler,
  validation: FileMutationValidation = {}
) {
  const versions = new Map<string, { revision: string; text: boolean }>()
  const run = (
    operation: import('@tylina/editor-host/workspace-file-commands').WorkspaceFileCommand['operation'],
    args: Record<string, unknown>,
    context: ToolInvocationContext,
    expectedSourceRevision?: number
  ) => command({ kind: 'file-command', operation, args,
    ...(expectedSourceRevision === undefined ? {} : { expectedSourceRevision }) }, context.signal)
  registry.registerTool('read', {
    description: 'Read workspace UTF-8 text with line numbers, or inspect binary file size. offset is the one-based first line and limit is the maximum line count. Use another offset when the result says more lines remain. Concurrency versions stay inside the host.',
    inputSchema: z.object({ file_path: filePath,
      offset: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(MAX_READ_LINES).default(MAX_READ_LINES) }).strict(),
    annotations: annotations('Read file', true)
  }, async ({ file_path, offset, limit }, context) => {
    const result = await run('read', {
      file: file_path,
      limit: MAX_WORKSPACE_TEXT_CODE_UNITS
    }, context)
    if (typeof result.version !== 'string' || typeof result.bytes !== 'number' ||
      !(typeof result.text === 'string' || result.text === null)) {
      throw new Error('The workspace returned invalid file metadata')
    }
    if (result.text === null) {
      versions.set(file_path, { revision: result.version, text: false })
      return receipt({ path: file_path, bytes: result.bytes }, [
        `<path>${file_path}</path>`,
        '<type>binary</type>',
        `<size>${result.bytes} bytes</size>`
      ].join('\n'))
    }
    if (result.truncated !== false || result.offset !== 0 ||
      result.totalCodeUnits !== result.text.length) {
      throw new Error('The workspace returned an invalid text window')
    }
    const window = createLineWindow(result.text, offset, limit)
    versions.set(file_path, { revision: result.version, text: true })
    return receipt({
      path: file_path,
      offset,
      lines: window.lines,
      totalLines: window.totalLines
    }, formatLineWindow(file_path, window))
  })
  registry.registerTool('edit', {
    description: 'Edit an existing UTF-8 workspace file by replacing literal old_string with new_string. By default old_string must occur exactly once; set replace_all for every occurrence. Read the file first. The editor preserves unrelated changes and Undo.',
    inputSchema: z.object({
      file_path: filePath,
      old_string: text.min(1),
      new_string: text,
      replace_all: z.boolean().default(false),
      allow_compile_errors: z.boolean().default(false)
        .describe('Allow an unavoidable intermediate state in a planned multi-edit change. Do not use this to bypass a rejected complete edit; fix that candidate and retry. Default false.')
    }).strict().refine(({ old_string, new_string }) => old_string !== new_string,
      'old_string and new_string must differ'),
    annotations: annotations('Edit file', false)
  }, async ({ file_path, old_string, new_string, replace_all, allow_compile_errors }, context) => {
    const read = await run('read', {
      file: file_path,
      limit: MAX_WORKSPACE_TEXT_CODE_UNITS
    }, context)
    if (typeof read.text !== 'string') throw new Error('The file is not readable UTF-8 text')
    if (read.truncated) throw new Error('The file is too large for a single text edit')
    const offsets = literalMatchOffsets(read.text, old_string)
    if (offsets.length === 0) {
      throw new Error('old_string was not found. Read the current file and use its exact text.')
    }
    if (!replace_all && offsets.length > 1) {
      throw new Error('old_string matches more than once. Include more surrounding text or set replace_all.')
    }
    const selected = replace_all ? offsets : offsets.slice(0, 1)
    const nextText = selected.length <= 64
      ? applyLiteralEdits(read.text, selected, old_string.length, new_string)
      : read.text.replaceAll(old_string, new_string)
    const preflightResult = await preflight(
      { filePath: file_path, content: nextText },
      allow_compile_errors,
      context.signal
    )
    const result = selected.length <= 64
      ? await run('edit', {
          file: file_path,
          expectedVersion: read.version,
          edits: selected.map((start) => ({
            start,
            end: start + old_string.length,
            text: new_string
          }))
        }, context, preflightResult.expectedSourceRevision)
      : await run('write', {
          file: file_path,
          contents: nextText,
          expectedVersion: read.version
        }, context, preflightResult.expectedSourceRevision)
    rememberVersion(file_path, result, true)
    const publication = toTylinaMcpPublicationReceipt(result)
    return receipt({ path: file_path, ...publication,
      ...(preflightResult.compileCheck ? { compileCheck: preflightResult.compileCheck } : {}) },
      mutationReceipt(
        `Edited ${file_path}.`,
        `Edited ${file_path}; saving is incomplete. Do not repeat the edit.`,
        publication.saved,
        preflightResult.compileCheck
      ))
  })
  registry.registerTool('write', {
    description: 'Create a workspace file, or replace a file you have read in this session. Use edit for small changes. Pass the complete replacement directly in this call instead of first repeating it in a separate response. The host checks concurrent changes internally.',
    inputSchema: z.object({
      file_path: filePath,
      content: text,
      allow_compile_errors: z.boolean().default(false)
        .describe('Allow an unavoidable intermediate state in a planned multi-edit change. Do not use this to bypass a rejected complete replacement; fix that candidate and retry. Default false.')
    }).strict(), annotations: annotations('Write file', false)
  }, async ({ file_path, content, allow_compile_errors }, context) => {
    const known = versions.get(file_path)
    if (known && !known.text) {
      throw new Error('write accepts UTF-8 text only and cannot replace a binary file.')
    }
    const preflightResult = await preflight(
      { filePath: file_path, content },
      allow_compile_errors,
      context.signal
    )
    const result = await run('write', {
      file: file_path,
      contents: content,
      expectedVersion: known?.revision ?? null
    }, context, preflightResult.expectedSourceRevision)
    rememberVersion(file_path, result, true)
    const publication = toTylinaMcpPublicationReceipt(result)
    return receipt({ path: file_path, ...publication,
      ...(preflightResult.compileCheck ? { compileCheck: preflightResult.compileCheck } : {}) },
      mutationReceipt(
        `Wrote ${file_path}.`,
        `Updated ${file_path}; saving is incomplete. Do not repeat the write.`,
        publication.saved,
        preflightResult.compileCheck
      ))
  })
  registry.registerTool('remove', {
    description: 'Delete one workspace file you have read in this session. Only delete files the user asked to remove. Concurrent changes are checked by the host.',
    inputSchema: z.object({
      file_path: filePath,
      allow_compile_errors: z.boolean().default(false)
        .describe('Allow an unavoidable intermediate state in a planned multi-edit change. Do not use this to bypass a rejected complete deletion; fix the plan and retry. Default false.')
    }).strict(), annotations: annotations('Delete file', false)
  }, async ({ file_path, allow_compile_errors }, context) => {
    const known = versions.get(file_path)
    if (!known) throw new Error('Read the file before deleting it.')
    const preflightResult = await preflight(
      { filePath: file_path, content: null },
      allow_compile_errors,
      context.signal
    )
    const result = await run('remove', {
      files: [{ file: file_path, expectedVersion: known.revision }]
    }, context, preflightResult.expectedSourceRevision)
    versions.delete(file_path)
    const publication = toTylinaMcpPublicationReceipt(result)
    return receipt({ path: file_path, ...publication,
      ...(preflightResult.compileCheck ? { compileCheck: preflightResult.compileCheck } : {}) },
      mutationReceipt(
        `Removed ${file_path}.`,
        `Removed ${file_path}; saving is incomplete. Do not repeat the removal.`,
        publication.saved,
        preflightResult.compileCheck
      ))
  })
  registry.registerTool('list', {
    description: 'List one bounded directory page without reading file contents. Empty path means the workspace root. Follow nextCursor with cursor, or nextOffset with offset, only when there are more entries.',
    inputSchema: z.object({
      path: z.string().max(8192).default(''),
      cursor: z.string().max(1024).optional(),
      offset: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(MAX_DIRECTORY_PAGE_ITEMS)
        .default(MAX_DIRECTORY_PAGE_ITEMS)
    }).strict(),
    annotations: annotations('List directory', true)
  }, async ({ path, cursor, offset, limit }, context) => {
    const result = await run('list', { directory: path, cursor, offset, limit }, context)
    const page = boundDirectoryPage(path, result, offset ?? 0)
    return receipt(page, formatDirectoryPage(path, page))
  })

  function rememberVersion(
    file_path: string,
    result: Record<string, unknown>,
    isText: boolean
  ): void {
    const files = Array.isArray(result.files) ? result.files : []
    const receipt = files.find((entry): entry is Record<string, unknown> =>
      Boolean(entry) && typeof entry === 'object' &&
      (entry as Record<string, unknown>).file === file_path)
    if (typeof receipt?.version === 'string') {
      versions.set(file_path, { revision: receipt.version, text: isText })
    } else {
      versions.delete(file_path)
    }
  }

  async function preflight(
    request: { filePath: string; content: string | null },
    allowCompileErrors: boolean,
    signal?: AbortSignal
  ): Promise<MutationPreflight> {
    if (allowCompileErrors) {
      return { compileCheck: 'skipped-explicitly' }
    }
    if (!validation.validateMutation) return { compileCheck: null }
    return validation.validateMutation(request, signal)
  }
}

function mutationReceipt(
  success: string,
  incomplete: string,
  saved: boolean,
  compileCheck: CompileCheck | null
): string {
  const lines = [saved ? success : incomplete]
  if (compileCheck === 'skipped-explicitly') {
    lines.push('Main-document compilation preflight was explicitly skipped.')
  } else if (compileCheck === 'unavailable-no-main') {
    lines.push('No current main document was available for compilation preflight.')
  }
  return lines.join('\n')
}

function applyLiteralEdits(
  source: string,
  offsets: number[],
  replacedLength: number,
  replacement: string
): string {
  let result = source
  for (const offset of [...offsets].reverse()) {
    result = result.slice(0, offset) + replacement + result.slice(offset + replacedLength)
  }
  return result
}

function formatDirectoryPage(path: string, result: Record<string, unknown>): string {
  const files = Array.isArray(result.files)
    ? result.files.filter((entry): entry is Record<string, unknown> =>
      Boolean(entry) && typeof entry === 'object')
    : []
  const lines = [
    `Directory ${path || '.'}: ${files.length} entr${files.length === 1 ? 'y' : 'ies'}.`,
    ...files.map((entry) => `- ${String(entry.file ?? '')}${
      typeof entry.kind === 'string' ? ` (${entry.kind})` : ''
    }`)
  ]
  if (typeof result.nextCursor === 'string') {
    lines.push(`More entries: continue with cursor ${result.nextCursor}.`)
  } else if (typeof result.nextOffset === 'number') {
    lines.push(`More entries: continue with offset ${result.nextOffset}.`)
  }
  return lines.join('\n')
}

function boundDirectoryPage(
  path: string,
  result: Record<string, unknown>,
  offset: number
): Record<string, unknown> {
  const files = Array.isArray(result.files)
    ? result.files.filter((entry): entry is Record<string, unknown> =>
      Boolean(entry) && typeof entry === 'object')
    : []
  if (formatDirectoryPage(path, result).length <= MAX_DIRECTORY_OUTPUT_CHARACTERS) {
    return result
  }
  let retained: Record<string, unknown>[] = []
  for (const entry of files) {
    const candidate = [...retained, entry]
    const page = {
      ...result,
      files: candidate,
      nextOffset: offset + candidate.length
    }
    if (formatDirectoryPage(path, page).length > MAX_DIRECTORY_OUTPUT_CHARACTERS) {
      break
    }
    retained = candidate
  }
  if (retained.length === 0) {
    throw new Error('A directory entry is too long to return safely')
  }
  if (typeof result.nextCursor === 'string') {
    throw new Error(
      `Directory entries are unusually long. Retry this cursor with limit=${retained.length}.`
    )
  }
  return {
    ...result,
    files: retained,
    nextOffset: offset + retained.length
  }
}

interface ReadLine {
  number: number
  text: string
}

interface ReadLineWindow {
  lines: ReadLine[]
  totalLines: number
}

function createLineWindow(source: string, offset: number, limit: number): ReadLineWindow {
  const sourceLines = logicalLines(source)
  const maximumOffset = Math.max(sourceLines.length, 1)
  if (offset > maximumOffset) {
    throw new Error(`Cannot read line ${offset}; ${sourceLines.length === 1 ? 'the file has only 1 line' : `the file has only ${sourceLines.length} lines`}.`)
  }
  const lines: ReadLine[] = []
  let bodyBytes = 0
  for (let index = offset - 1; index < sourceLines.length && lines.length < limit; index++) {
    const line = boundedLine(sourceLines[index])
    const rendered = `${index + 1}: ${line}\n`
    const bytes = new TextEncoder().encode(rendered).byteLength
    if (lines.length > 0 && bodyBytes + bytes > MAX_READ_BODY_BYTES) break
    lines.push({ number: index + 1, text: line })
    bodyBytes += bytes
  }
  return { lines, totalLines: sourceLines.length }
}

function logicalLines(source: string): string[] {
  if (source.length === 0) return []
  const lines = source.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.map((line) => line.endsWith('\r') ? line.slice(0, -1) : line)
}

function boundedLine(line: string): string {
  if (line.length <= MAX_READ_LINE_CODE_UNITS) return line
  let end = MAX_READ_LINE_CODE_UNITS
  const left = line.charCodeAt(end - 1), right = line.charCodeAt(end)
  if (left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff) end--
  return `${line.slice(0, end)}… [line truncated]`
}

function formatLineWindow(filePath: string, window: ReadLineWindow): string {
  const last = window.lines.at(-1)?.number ?? 0
  const footer = last < window.totalLines
    ? `(Showing lines ${window.lines[0]?.number ?? 1}-${last} of ${window.totalLines}. Use offset=${last + 1} to continue.)`
    : `(End of file - total ${window.totalLines} lines)`
  return [
    `<path>${filePath}</path>`,
    '<type>file</type>',
    '<content>',
    ...window.lines.map((line) => `${line.number}: ${line.text}`),
    footer,
    '</content>'
  ].join('\n')
}

function literalMatchOffsets(source: string, needle: string): number[] {
  const offsets: number[] = []
  for (let offset = source.indexOf(needle); offset >= 0;
    offset = source.indexOf(needle, offset + needle.length)) {
    offsets.push(offset)
  }
  return offsets
}
