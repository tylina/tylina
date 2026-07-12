import type { WorkspaceState } from '@tylina/document-intelligence'

import { createSourceEditorDocument, type LspRange } from '../source-editor/model'
import { isSameMonacoSourceEditorUri } from '../source-editor/uri'

export interface SidebarSourceItem {
  name: string
  detail: string
  filePath: string
  range: LspRange
  depth: number
}

export function normalizeDocumentOutline(
  value: unknown,
  filePath: string
): SidebarSourceItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate) => flattenDocumentSymbol(candidate, filePath, 0))
}

export function normalizeWorkspaceLabels(
  value: unknown,
  workspace: WorkspaceState
): SidebarSourceItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate) => {
    if (!isRecord(candidate) || typeof candidate.name !== 'string') return []
    const location = isRecord(candidate.location) ? candidate.location : null
    const range = location ? normalizeLspRange(location.range) : null
    const filePath = location && typeof location.uri === 'string'
      ? findWorkspaceFilePathForUri(workspace, location.uri)
      : null
    return range && filePath
      ? [{ name: candidate.name, detail: '', filePath, range, depth: 0 }]
      : []
  })
}

export function lspPositionToSourceOffset(
  source: string,
  position: { line: number; character: number }
): number {
  if (position.line < 0 || position.character < 0) return 0
  let line = 0
  let lineStart = 0
  while (line < position.line) {
    const nextBreak = source.indexOf('\n', lineStart)
    if (nextBreak === -1) return source.length
    lineStart = nextBreak + 1
    line += 1
  }
  const lineEnd = source.indexOf('\n', lineStart)
  return Math.min(lineEnd === -1 ? source.length : lineEnd, lineStart + position.character)
}

function flattenDocumentSymbol(
  candidate: unknown,
  filePath: string,
  depth: number
): SidebarSourceItem[] {
  if (!isRecord(candidate) || typeof candidate.name !== 'string') return []
  const range = normalizeLspRange(candidate.selectionRange) ?? normalizeLspRange(candidate.range)
  if (!range) return []
  const current = {
    name: candidate.name,
    detail: typeof candidate.detail === 'string' ? candidate.detail : '',
    filePath,
    range,
    depth
  }
  const children = Array.isArray(candidate.children)
    ? candidate.children.flatMap((child) => flattenDocumentSymbol(child, filePath, depth + 1))
    : []
  return [current, ...children]
}

function findWorkspaceFilePathForUri(workspace: WorkspaceState, uri: string): string | null {
  for (const filePath of Object.keys(workspace.files)) {
    if (isSameMonacoSourceEditorUri(createSourceEditorDocument({ workspace, filePath }).uri, uri)) {
      return filePath
    }
  }
  return null
}

function normalizeLspRange(value: unknown): LspRange | null {
  if (!isRecord(value)) return null
  const start = normalizeLspPosition(value.start)
  const end = normalizeLspPosition(value.end)
  return start && end ? { start, end } : null
}

function normalizeLspPosition(value: unknown): { line: number; character: number } | null {
  return isRecord(value) && Number.isInteger(value.line) && Number.isInteger(value.character)
    ? { line: value.line as number, character: value.character as number }
    : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
