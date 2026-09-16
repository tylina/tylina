import { z } from 'zod'
import { ToolRegistry, type ToolInvocationContext, type ToolResult } from '@tylina/agent-tools/registry'
import { toTylinaMcpPublicationReceipt } from '@tylina/agent-tools/file-command-gateway'
import { MAX_WORKSPACE_TEXT_CODE_UNITS } from '@tylina/agent-tools/files'

type FileCall = (name: string, args: unknown, context?: ToolInvocationContext) => Promise<ToolResult>
const filePath = z.string().min(1).max(8192)
const text = z.string().max(MAX_WORKSPACE_TEXT_CODE_UNITS)
const MAX_READ_LINES = 2_000
const MAX_READ_LINE_CODE_UNITS = 2_000
const MAX_READ_BODY_BYTES = 50 * 1024
const receipt = (value: object, message: string): ToolResult => ({ structuredContent: value,
  content: [{ type: 'text', text: message }] })
const annotations = (title: string, readOnlyHint: boolean) => ({ title, readOnlyHint,
  destructiveHint: !readOnlyHint, idempotentHint: readOnlyHint, openWorldHint: false })

/** Browser harness file tools: familiar text operations over the editor's canonical owner. */
export function registerBrowserFileTools(registry: ToolRegistry, call: FileCall) {
  const versions = new Map<string, { revision: string; text: boolean }>()
  const run = async (name: string, args: unknown, context: ToolInvocationContext) => {
    const response = await call(name, args, context)
    if (response.isError) throw new Error(response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n'))
    if (!response.structuredContent) throw new Error('The workspace returned no file receipt')
    return response.structuredContent as Record<string, unknown>
  }
  registry.registerTool('read', {
    description: 'Read workspace UTF-8 text with line numbers, or inspect binary file size. offset is the one-based first line and limit is the maximum line count. Use another offset when the result says more lines remain. Concurrency versions stay inside the host.',
    inputSchema: z.object({ file_path: filePath,
      offset: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(MAX_READ_LINES).default(MAX_READ_LINES) }).strict(),
    annotations: annotations('Read file', true)
  }, async ({ file_path, offset, limit }, context) => {
    const result = await run('tylina_read_file', {
      file: file_path,
      limit: MAX_WORKSPACE_TEXT_CODE_UNITS
    }, context)
    if (typeof result.sha256 !== 'string' || typeof result.bytes !== 'number' ||
      !(typeof result.text === 'string' || result.text === null)) {
      throw new Error('The workspace returned invalid file metadata')
    }
    if (result.text === null) {
      versions.set(file_path, { revision: result.sha256, text: false })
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
    versions.set(file_path, { revision: result.sha256, text: true })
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
      replace_all: z.boolean().default(false)
    }).strict().refine(({ old_string, new_string }) => old_string !== new_string,
      'old_string and new_string must differ'),
    annotations: annotations('Edit file', false)
  }, async ({ file_path, old_string, new_string, replace_all }, context) => {
    const read = await run('tylina_read_file', {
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
    const result = selected.length <= 64
      ? await run('tylina_edit_file', {
          file: file_path,
          expectedSha256: read.sha256,
          edits: selected.map((start) => ({
            start,
            end: start + old_string.length,
            text: new_string
          }))
        }, context)
      : await run('tylina_write_file', {
          file: file_path,
          contents: read.text.replaceAll(old_string, new_string),
          expectedSha256: read.sha256
        }, context)
    rememberVersion(file_path, result, true)
    const publication = toTylinaMcpPublicationReceipt(result)
    return receipt({ path: file_path, ...publication }, publication.saved === false
      ? `Edited ${file_path}; saving is incomplete. Do not repeat the edit.`
      : `Edited ${file_path}.`)
  })
  registry.registerTool('write', {
    description: 'Create a workspace file, or replace a file you have read in this session. Use edit for small changes. The host checks concurrent changes internally.',
    inputSchema: z.object({ file_path: filePath, content: text }).strict(), annotations: annotations('Write file', false)
  }, async ({ file_path, content }, context) => {
    const known = versions.get(file_path)
    if (known && !known.text) {
      throw new Error('write accepts UTF-8 text only and cannot replace a binary file.')
    }
    const result = await run('tylina_write_file', {
      file: file_path,
      contents: content,
      expectedSha256: known?.revision ?? null
    }, context)
    rememberVersion(file_path, result, true)
    const publication = toTylinaMcpPublicationReceipt(result)
    return receipt({ path: file_path, ...publication }, publication.saved === false
      ? `Updated ${file_path}; saving is incomplete. Do not repeat the write.`
      : `Wrote ${file_path}.`)
  })
  registry.registerTool('remove', {
    description: 'Delete one workspace file you have read in this session. Only delete files the user asked to remove. Concurrent changes are checked by the host.',
    inputSchema: z.object({ file_path: filePath }).strict(), annotations: annotations('Delete file', false)
  }, async ({ file_path }, context) => {
    const known = versions.get(file_path)
    if (!known) throw new Error('Read the file before deleting it.')
    const result = await run('tylina_delete_files', {
      files: [{ file: file_path, expectedSha256: known.revision }]
    }, context)
    versions.delete(file_path)
    const publication = toTylinaMcpPublicationReceipt(result)
    return receipt({ path: file_path, ...publication }, publication.saved === false
      ? `Removed ${file_path}; saving is incomplete. Do not repeat the removal.`
      : `Removed ${file_path}.`)
  })
  registry.registerTool('list', {
    description: 'List a directory without reading file contents. Empty path means the workspace root. Follow nextCursor with cursor, or nextOffset with offset, only when there are more entries.',
    inputSchema: z.object({ path: z.string().max(8192).default(''), cursor: z.string().max(1024).optional(), offset: z.number().int().min(0).optional() }).strict(),
    annotations: annotations('List directory', true)
  }, async ({ path, cursor, offset }, context) => {
    const result = await run('tylina_list_files', { directory: path, cursor, offset }, context)
    return receipt(result, JSON.stringify(result, null, 2))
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
    if (typeof receipt?.sha256 === 'string') {
      versions.set(file_path, { revision: receipt.sha256, text: isText })
    } else {
      versions.delete(file_path)
    }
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
