import { z } from 'zod'
import { ToolRegistry, type ToolInvocationContext, type ToolResult } from '@tylina/agent-tools/registry'
import type { ReadTylinaMcpSkillResource } from '@tylina/agent-tools/skills'

type FileCall = (name: string, args: unknown, context?: ToolInvocationContext) => Promise<ToolResult>
const path = z.string().min(1).max(8192)
const text = z.string().max(384 * 1024)
const receipt = (value: object, message: string): ToolResult => ({ structuredContent: value,
  content: [{ type: 'text', text: message }] })
const annotations = (title: string, readOnlyHint: boolean) => ({ title, readOnlyHint,
  destructiveHint: !readOnlyHint, idempotentHint: readOnlyHint, openWorldHint: false })

/** Browser harness file tools: familiar text operations over the editor's canonical owner. */
export function registerBrowserFileTools(registry: ToolRegistry, call: FileCall, readSkill: ReadTylinaMcpSkillResource) {
  const versions = new Map<string, string>()
  const run = async (name: string, args: unknown, context: ToolInvocationContext) => {
    const response = await call(name, args, context)
    if (response.isError) throw new Error(response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n'))
    if (!response.structuredContent) throw new Error('The workspace returned no file receipt')
    return response.structuredContent as Record<string, unknown>
  }
  registry.registerTool('read', {
    description: 'Read workspace text or binary metadata. Text returns its current SHA-256 and content; binary files return their SHA-256 and byte count so document.import can bind an exact source snapshot. For a bundled Skill or reference use source="skills" and its resource path. Read only the relevant file; optional offset/limit support larger text files.',
    inputSchema: z.object({ path, source: z.enum(['workspace', 'skills']).default('workspace'),
      offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(128 * 1024).default(32 * 1024) }).strict(),
    annotations: annotations('Read file', true)
  }, async ({ path, source, offset, limit }, context) => {
    if (source === 'skills') {
      const result = await readSkill({ path })
      context.signal?.throwIfAborted()
      if (!result.available) throw new Error(result.error)
      const contents = result.content.slice(offset, offset + limit), truncated = offset + limit < result.content.length
      return receipt({ path, text: contents, truncated }, `${path}\n${contents}${truncated ? '\n[More content available]' : ''}`)
    }
    const result = await run('tylina_read_file', { file: path, offset, limit }, context)
    if (typeof result.sha256 !== 'string' || typeof result.bytes !== 'number' ||
      !(typeof result.text === 'string' || result.text === null)) {
      throw new Error('The workspace returned invalid file metadata')
    }
    if (result.text === null) {
      return receipt({
        path,
        text: null,
        bytes: result.bytes,
        sha256: result.sha256,
        truncated: false
      }, `${path}\n[Binary file: ${result.bytes} bytes; SHA-256 ${result.sha256}]`)
    }
    versions.set(path, result.sha256)
    return receipt({
      path,
      text: result.text,
      bytes: result.bytes,
      sha256: result.sha256,
      truncated: result.truncated
    }, `${path}\n${result.text}${result.truncated ? '\n[More content available]' : ''}`)
  })
  registry.registerTool('edit', {
    description: 'Replace one exact, unique occurrence of oldText with newText in a workspace file. Include surrounding text to distinguish repeated matches. No hashes or character offsets are needed. The editor preserves unrelated changes and Undo.',
    inputSchema: z.object({ path, oldText: text.min(1), newText: text }).strict(),
    annotations: annotations('Edit file', false)
  }, async ({ path, oldText, newText }, context) => {
    const read = await run('tylina_read_file', { file: path, limit: 128 * 1024 }, context)
    if (typeof read.text !== 'string') throw new Error('The file is not readable UTF-8 text')
    if (read.truncated) throw new Error('The file is too large for a single text edit')
    const start = read.text.indexOf(oldText)
    if (start < 0) throw new Error('oldText was not found. Read the current file and use its exact text.')
    if (read.text.indexOf(oldText, start + 1) >= 0) throw new Error('oldText matches more than once. Include more surrounding text.')
    const result = await run('tylina_edit_file', { file: path, expectedSha256: read.sha256,
      edits: [{ start, end: start + oldText.length, text: newText }] }, context)
    versions.delete(path)
    return receipt(result, result.saved === false ? `Edited ${path}; saving is incomplete. Do not repeat the edit.` : `Edited ${path}.`)
  })
  registry.registerTool('write', {
    description: 'Create a workspace file, or replace a file you have read in this session. Use edit for small changes. The host checks concurrent changes internally.',
    inputSchema: z.object({ path, content: text }).strict(), annotations: annotations('Write file', false)
  }, async ({ path, content }, context) => {
    const result = await run('tylina_write_file', { file: path, contents: content, expectedSha256: versions.get(path) ?? null }, context)
    versions.delete(path)
    return receipt(result, result.saved === false ? `Updated ${path}; saving is incomplete. Do not repeat the write.` : `Wrote ${path}.`)
  })
  registry.registerTool('remove', {
    description: 'Delete one workspace file you have read in this session. Only delete files the user asked to remove. Concurrent changes are checked by the host.',
    inputSchema: z.object({ path }).strict(), annotations: annotations('Delete file', false)
  }, async ({ path }, context) => {
    const version = versions.get(path)
    if (!version) throw new Error('Read the file before deleting it.')
    const result = await run('tylina_delete_files', { files: [{ file: path, expectedSha256: version }] }, context)
    versions.delete(path)
    return receipt(result, result.saved === false ? `Removed ${path}; saving is incomplete. Do not repeat the removal.` : `Removed ${path}.`)
  })
  registry.registerTool('list', {
    description: 'List a directory without reading file contents. Empty path means the workspace root. Follow nextCursor with cursor, or nextOffset with offset, only when there are more entries.',
    inputSchema: z.object({ path: z.string().max(8192).default(''), cursor: z.string().max(1024).optional(), offset: z.number().int().min(0).optional() }).strict(),
    annotations: annotations('List directory', true)
  }, async ({ path, cursor, offset }, context) => {
    const result = await run('tylina_list_files', { directory: path, cursor, offset }, context)
    return receipt(result, JSON.stringify(result, null, 2))
  })
}

/** Metadata for read-only session restoration; never opens a workspace. */
export function createBrowserFileToolDefinitions() {
  const registry = new ToolRegistry()
  const unavailable = async (): Promise<never> => { throw new Error('File tools require an active workspace') }
  registerBrowserFileTools(registry, unavailable, unavailable)
  return registry.definitions()
}
