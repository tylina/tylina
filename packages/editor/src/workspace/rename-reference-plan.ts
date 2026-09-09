import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceState } from '@tylina/document-intelligence'
import { createSourceEditorUri, lspPositionToSourceOffset, sourceOffsetToLspPosition } from '../source-editor/model'
import { isSameMonacoSourceEditorUri } from '../source-editor/uri'
import { resolveWorkspacePathReference, isWorkspacePathDescendant } from '@tylina/editor-host/workspace-path'

export class RenameReferenceFilesNeeded extends Error {
  constructor(readonly paths: string[]) {
    super('Rename needs the original contents of referenced files')
  }
}

interface Position { line: number; character: number }
interface TextEdit { range: { start: Position; end: Position }; newText: string }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid rename edit')
  return value as Record<string, unknown>
}
function readPosition(value: unknown): Position {
  const p = object(value)
  if (!Number.isSafeInteger(p.line) || !Number.isSafeInteger(p.character) || (p.line as number) < 0 || (p.character as number) < 0) throw new Error('Invalid rename position')
  return p as unknown as Position
}
function readEdits(value: unknown): TextEdit[] {
  if (!Array.isArray(value)) throw new Error('Invalid rename edits')
  return value.map(value => {
    const edit = object(value), range = object(edit.range)
    if (typeof edit.newText !== 'string') throw new Error('Invalid rename text')
    return { newText: edit.newText, range: { start: readPosition(range.start), end: readPosition(range.end) } }
  })
}

/** Validate the complete provider receipt before changing any canonical text. */
export function applyRenameReferencePlan(record: PersistedWorkspaceRecord, workspace: WorkspaceState, receipt: unknown): PersistedWorkspaceRecord {
  if (receipt === null || receipt === undefined) return record
  const parsed = object(receipt)
  const groups: Array<{ uri: string; edits: TextEdit[] }> = []
  if (parsed.changes !== undefined) for (const [uri, edits] of Object.entries(object(parsed.changes))) groups.push({ uri, edits: readEdits(edits) })
  if (parsed.documentChanges !== undefined) {
    if (!Array.isArray(parsed.documentChanges)) throw new Error('Invalid rename document changes')
    for (const value of parsed.documentChanges) {
      const change = object(value), document = object(change.textDocument)
      if (typeof document.uri !== 'string' || change.kind !== undefined) throw new Error('Unexpected rename resource operation')
      groups.push({ uri: document.uri, edits: readEdits(change.edits) })
    }
  }
  const byFile = new Map<string, Array<{ start: number; end: number; text: string }>>()
  const knownPaths = [...new Set([...(record.filePaths ?? []), ...Object.keys(record.files)])]
  const resolved = groups.map(group => {
    const path = knownPaths.find(path => isSameMonacoSourceEditorUri(
      createSourceEditorUri({ workspace, filePath: path }), group.uri)) ?? resolveWorkspacePathReference({ rootPath: record.rootPath, reference: group.uri })
    if (!path || !isWorkspacePathDescendant(path, record.rootPath)) throw new Error('The rename references an external file')
    return { ...group, path }
  })
  const missing = [...new Set(resolved.filter(group => group.edits.length && !record.files[group.path]).map(group => group.path))]
  if (missing.length) throw new RenameReferenceFilesNeeded(missing)
  for (const group of resolved) {
    if (!group.edits.length) continue
    const path = group.path
    const text = record.files[path].contents
    const edits = byFile.get(path) ?? []
    for (const edit of group.edits) {
      const start = lspPositionToSourceOffset(text, edit.range.start), end = lspPositionToSourceOffset(text, edit.range.end)
      const exact = (offset: number, p: Position) => {
        const actual = sourceOffsetToLspPosition(text, offset)
        return actual.line === p.line && actual.character === p.character
      }
      if (end < start || !exact(start, edit.range.start) || !exact(end, edit.range.end)) throw new Error('The rename returned an invalid source range')
      edits.push({ start, end, text: edit.newText })
    }
    byFile.set(path, edits)
  }
  const files = { ...record.files }
  for (const [path, edits] of byFile) {
    edits.sort((a, b) => a.start - b.start || a.end - b.end)
    for (let index = 1; index < edits.length; index++) {
      if (edits[index].start < edits[index - 1].end || edits[index].start === edits[index - 1].start) throw new Error('The rename returned overlapping source edits')
    }
    let text = files[path].contents
    for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
    files[path] = { ...files[path], contents: text }
  }
  return { ...record, files }
}
