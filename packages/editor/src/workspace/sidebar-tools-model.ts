import type { WorkspaceState } from '@tylina/document-intelligence'

import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import { createSourceEditorDocument, type LspRange } from '../source-editor/model'
import { isSameMonacoSourceEditorUri } from '../source-editor/uri'

export interface SidebarSourceItem {
  id: string
  kind: 'heading' | 'variable' | 'function' | 'label' | 'label-group' | 'location'
  name: string
  detail: string
  filePath: string
  /** Complete semantic definition/target range used for navigation and Document editing. */
  range: LspRange
  /** Identifier/token range used only to identify the symbol and support rename surfaces. */
  selectionRange: LspRange
  children: SidebarSourceItem[]
}

export function normalizeDocumentOutline(
  value: unknown,
  filePath: string
): SidebarSourceItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate) => flattenHeadingSymbol(candidate, filePath))
}

export function normalizeWorkspaceSymbols(
  value: unknown,
  workspace: WorkspaceState
): SidebarSourceItem[] {
  return normalizeWorkspaceSymbolInformation(value, workspace, (kind) => {
    if (kind === 12) return 'function'
    if (kind === 13) return 'variable'
    return null
  })
}

export function normalizeDocumentSymbols(
  value: unknown,
  filePath: string
): SidebarSourceItem[] {
  return normalizeDocumentSemanticItems(value, filePath, (kind) => {
    if (kind === 12) return 'function'
    if (kind === 13) return 'variable'
    return null
  })
}

export function normalizeDocumentLabels(
  value: unknown,
  filePath: string
): SidebarSourceItem[] {
  return normalizeDocumentSemanticItems(
    value,
    filePath,
    (kind) => kind === 14 ? 'label' : null
  )
}

export function normalizeWorkspaceLabels(
  value: unknown,
  workspace: WorkspaceState
): SidebarSourceItem[] {
  return groupSidebarLabels(normalizeWorkspaceLabelLocations(value, workspace))
}

export function normalizeWorkspaceLabelLocations(
  value: unknown,
  workspace: WorkspaceState
): SidebarSourceItem[] {
  return normalizeWorkspaceSymbolInformation(
    value,
    workspace,
    () => 'label'
  )
}

export function mergeSidebarSourceItems(
  ...groups: SidebarSourceItem[][]
): SidebarSourceItem[] {
  const merged = new Map<string, SidebarSourceItem>()
  for (const item of groups.flat()) {
    const current = merged.get(item.id)
    if (!current || isBroaderRange(item.range, current.range)) {
      merged.set(item.id, item)
    }
  }
  return [...merged.values()]
}

export function groupSidebarLabels(labels: SidebarSourceItem[]): SidebarSourceItem[] {
  const labelsByName = new Map<string, SidebarSourceItem[]>()
  for (const label of labels) {
    const occurrences = labelsByName.get(label.name) ?? []
    occurrences.push(label)
    labelsByName.set(label.name, occurrences)
  }

  return [...labelsByName.entries()].map(([name, occurrences]) => {
    if (occurrences.length === 1) return occurrences[0]
    const first = occurrences[0]
    return {
      ...first,
      id: `label-group:${name}`,
      kind: 'label-group',
      detail: String(occurrences.length),
      children: occurrences.map((occurrence) => ({
        ...occurrence,
        id: `${occurrence.id}:location`,
        kind: 'location',
        name: `${fileName(occurrence.filePath)}:${occurrence.range.start.line + 1}`
      }))
    }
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

function flattenHeadingSymbol(
  candidate: unknown,
  filePath: string
): SidebarSourceItem[] {
  if (!isRecord(candidate)) return []
  const isHeading = candidate.kind === 3 && typeof candidate.name === 'string'
  const range = normalizeLspRange(candidate.selectionRange) ?? normalizeLspRange(candidate.range)
  const current: SidebarSourceItem[] = isHeading && range
    ? [{
        id: `heading:${filePath}:${range.start.line}:${range.start.character}:${candidate.name as string}`,
        kind: 'heading',
        name: candidate.name as string,
        detail: typeof candidate.detail === 'string' ? candidate.detail : '',
        filePath,
        range,
        selectionRange: range,
        children: Array.isArray(candidate.children)
          ? candidate.children.flatMap((child) => flattenHeadingSymbol(child, filePath))
          : []
      }]
    : []
  const liftedChildren = !isHeading && Array.isArray(candidate.children)
    ? candidate.children.flatMap((child) =>
        flattenHeadingSymbol(child, filePath)
      )
    : []
  return [...current, ...liftedChildren]
}

function normalizeDocumentSemanticItems(
  value: unknown,
  filePath: string,
  normalizeKind: (kind: number) => SidebarSourceItem['kind'] | null
): SidebarSourceItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return []
    const kind = typeof candidate.kind === 'number'
      ? normalizeKind(candidate.kind)
      : null
    const selectionRange = normalizeLspRange(candidate.selectionRange) ??
      normalizeLspRange(candidate.range)
    const range = normalizeLspRange(candidate.range) ?? selectionRange
    const current = kind && typeof candidate.name === 'string' && range && selectionRange
      ? [{
          id: createSemanticItemId(kind, filePath, selectionRange, candidate.name),
          kind,
          name: candidate.name,
          detail: typeof candidate.detail === 'string' ? candidate.detail : '',
          filePath,
          range,
          selectionRange,
          children: []
        } satisfies SidebarSourceItem]
      : []
    const children = Array.isArray(candidate.children)
      ? normalizeDocumentSemanticItems(candidate.children, filePath, normalizeKind)
      : []
    return [...current, ...children]
  })
}

function normalizeWorkspaceSymbolInformation(
  value: unknown,
  workspace: WorkspaceState,
  normalizeKind: (kind: number) => SidebarSourceItem['kind'] | null
): SidebarSourceItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate) => {
    if (
      !isRecord(candidate) ||
      typeof candidate.name !== 'string' ||
      typeof candidate.kind !== 'number'
    ) return []
    const kind = normalizeKind(candidate.kind)
    if (!kind) return []
    const location = isRecord(candidate.location) ? candidate.location : null
    const range = location ? normalizeLspRange(location.range) : null
    const filePath = location && typeof location.uri === 'string'
      ? findWorkspaceFilePathForUri(workspace, location.uri)
      : null
    return range && filePath
      ? [{
          id: `${kind}:${filePath}:${range.start.line}:${range.start.character}:${candidate.name}`,
          kind,
          name: candidate.name,
          detail: '',
          filePath,
          range,
          selectionRange: range,
          children: []
        }]
      : []
  })
}

function fileName(filePath: string): string {
  return createWorkspacePathBasename(filePath) || filePath
}

function createSemanticItemId(
  kind: SidebarSourceItem['kind'],
  filePath: string,
  selectionRange: LspRange,
  name: string
): string {
  return `${kind}:${filePath}:${selectionRange.start.line}:${selectionRange.start.character}:${name}`
}

function isBroaderRange(candidate: LspRange, current: LspRange): boolean {
  return (
    compareLspPositions(candidate.start, current.start) <= 0 &&
    compareLspPositions(candidate.end, current.end) >= 0 &&
    (
      compareLspPositions(candidate.start, current.start) < 0 ||
      compareLspPositions(candidate.end, current.end) > 0
    )
  )
}

function compareLspPositions(
  left: { line: number; character: number },
  right: { line: number; character: number }
): number {
  return left.line - right.line || left.character - right.character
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
