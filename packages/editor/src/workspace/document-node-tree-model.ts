import IconAdjustmentsHorizontal from '@tabler/icons-react/dist/esm/icons/IconAdjustmentsHorizontal.mjs'
import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconBox from '@tabler/icons-react/dist/esm/icons/IconBox.mjs'
import IconBraces from '@tabler/icons-react/dist/esm/icons/IconBraces.mjs'
import IconCodeDots from '@tabler/icons-react/dist/esm/icons/IconCodeDots.mjs'
import IconFileArrowRight from '@tabler/icons-react/dist/esm/icons/IconFileArrowRight.mjs'
import IconFileImport from '@tabler/icons-react/dist/esm/icons/IconFileImport.mjs'
import IconHeading from '@tabler/icons-react/dist/esm/icons/IconHeading.mjs'
import IconList from '@tabler/icons-react/dist/esm/icons/IconList.mjs'
import IconListNumbers from '@tabler/icons-react/dist/esm/icons/IconListNumbers.mjs'
import IconMath from '@tabler/icons-react/dist/esm/icons/IconMath.mjs'
import IconMessageCode from '@tabler/icons-react/dist/esm/icons/IconMessageCode.mjs'
import IconPhoto from '@tabler/icons-react/dist/esm/icons/IconPhoto.mjs'
import IconPilcrow from '@tabler/icons-react/dist/esm/icons/IconPilcrow.mjs'
import IconQuote from '@tabler/icons-react/dist/esm/icons/IconQuote.mjs'
import IconTable from '@tabler/icons-react/dist/esm/icons/IconTable.mjs'
import IconVariable from '@tabler/icons-react/dist/esm/icons/IconVariable.mjs'
import IconVocabulary from '@tabler/icons-react/dist/esm/icons/IconVocabulary.mjs'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import type { useI18n } from '../app/locale'

export interface DocumentNodeEntry {
  node: DocumentNode
  path: DocumentNode[]
}

export function documentNodeIcon(kind: DocumentNode['kind']): typeof IconPilcrow {
  if (kind === 'heading') return IconHeading
  if (kind === 'paragraph') return IconPilcrow
  if (kind === 'bulletItem') return IconList
  if (kind === 'numberedItem') return IconListNumbers
  if (kind === 'termItem') return IconVocabulary
  if (kind === 'equation') return IconMath
  if (kind === 'figure') return IconPhoto
  if (kind === 'table') return IconTable
  if (kind === 'raw') return IconCodeDots
  if (kind === 'binding') return IconVariable
  if (kind === 'rule') return IconAdjustmentsHorizontal
  if (kind === 'import') return IconFileImport
  if (kind === 'include') return IconFileArrowRight
  if (kind === 'code') return IconBraces
  if (kind === 'argument') return IconBraces
  if (kind === 'content') return IconBox
  if (kind === 'comment') return IconMessageCode
  if (kind === 'error') return IconAlertTriangle
  return IconQuote
}

export function documentNodeKindLabel(
  kind: DocumentNode['kind'],
  t: ReturnType<typeof useI18n>['t']
): string {
  return t(`nodes.kind.${kind}` as Parameters<typeof t>[0])
}

export function collectInitiallyExpandedNodeIds(
  nodes: DocumentNode[],
  depth = 0
): Set<string> {
  const expanded = new Set<string>()
  for (const node of nodes) {
    const isArgumentProjection = node.children.length > 0 &&
      node.children.every((child) => child.kind === 'argument' || child.kind === 'content')
    if (node.children.length > 0 && depth === 0 && !isArgumentProjection) {
      expanded.add(node.id)
    }
    for (const childId of collectInitiallyExpandedNodeIds(node.children, depth + 1)) {
      expanded.add(childId)
    }
  }
  return expanded
}

export function collectNodeIds(nodes: DocumentNode[]): string[] {
  return nodes.flatMap((node) => [node.id, ...collectNodeIds(node.children)])
}

export function collectVisibleNodeIds(
  nodes: DocumentNode[],
  expandedNodes: Set<string>
): string[] {
  return nodes.flatMap((node) => [
    node.id,
    ...(expandedNodes.has(node.id)
      ? collectVisibleNodeIds(node.children, expandedNodes)
      : [])
  ])
}

export function collectDocumentNodeEntries(
  nodes: DocumentNode[],
  parentPath: DocumentNode[] = []
): DocumentNodeEntry[] {
  return nodes.flatMap((node) => {
    const path = [...parentPath, node]
    return [{ node, path }, ...collectDocumentNodeEntries(node.children, path)]
  })
}

export function findSelectedDocumentNode(
  entries: DocumentNodeEntry[],
  selectedRange: SourceRange | null,
  filePath: string,
  sourceRevision: number
): DocumentNodeEntry | null {
  if (!selectedRange || selectedRange.filePath !== filePath) return null
  const boundEntries = entries.filter(
    ({ node }) => node.sourceRevision === sourceRevision && node.range.filePath === filePath
  )
  const exact = boundEntries.find(({ node }) => isSameSourceRange(node.range, selectedRange))
  if (exact) return exact

  let selected: DocumentNodeEntry | null = null
  for (const entry of boundEntries) {
    if (!containsSourceRange(entry.node.range, selectedRange)) continue
    if (
      !selected ||
      sourceRangeLength(entry.node.range) < sourceRangeLength(selected.node.range) ||
      (
        sourceRangeLength(entry.node.range) === sourceRangeLength(selected.node.range) &&
        entry.path.length > selected.path.length
      )
    ) selected = entry
  }
  return selected
}

export function readDocumentNodeSource(
  node: DocumentNode,
  filePath: string,
  sourceRevision: number,
  source: string
): string | null {
  const { start, end } = node.range
  if (
    node.sourceRevision !== sourceRevision ||
    node.range.filePath !== filePath ||
    !Number.isInteger(start.offset) ||
    !Number.isInteger(end.offset) ||
    start.offset < 0 ||
    start.offset > end.offset ||
    end.offset > source.length
  ) return null
  return source.slice(start.offset, end.offset)
}

export function findDocumentNode(nodes: DocumentNode[], id: string): DocumentNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const child = findDocumentNode(node.children, id)
    if (child) return child
  }
  return null
}

export function isListDocumentNode(
  node: DocumentNode | undefined | null
): node is DocumentNode & {
  kind: 'bulletItem' | 'numberedItem' | 'termItem'
} {
  return node?.kind === 'bulletItem' ||
    node?.kind === 'numberedItem' ||
    node?.kind === 'termItem'
}

export function toggleSetItem(current: Set<string>, item: string): Set<string> {
  const next = new Set(current)
  if (next.has(item)) next.delete(item)
  else next.add(item)
  return next
}

export function addSetItems(current: Set<string>, items: Set<string>): Set<string> {
  if ([...items].every((item) => current.has(item))) return current
  return new Set([...current, ...items])
}

export function sourceRangesOverlap(left: SourceRange, right: SourceRange): boolean {
  return left.filePath === right.filePath &&
    left.start.offset < right.end.offset &&
    right.start.offset < left.end.offset
}

export function documentNodeDropPosition({
  canMoveAsSibling,
  canMoveInside,
  clientY,
  top,
  height
}: {
  canMoveAsSibling: boolean
  canMoveInside: boolean
  clientY: number
  top: number
  height: number
}): 'before' | 'after' | 'inside' | null {
  if (!canMoveAsSibling) return canMoveInside ? 'inside' : null
  const normalizedHeight = Math.max(1, height)
  const relativeY = (clientY - top) / normalizedHeight
  if (!canMoveInside) return relativeY < 0.5 ? 'before' : 'after'
  if (relativeY < 0.25) return 'before'
  if (relativeY > 0.75) return 'after'
  return 'inside'
}

export function fileBasename(filePath: string): string {
  return createWorkspacePathBasename(filePath) || filePath
}

function isSameSourceRange(left: SourceRange, right: SourceRange): boolean {
  return left.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
}

function containsSourceRange(container: SourceRange, selected: SourceRange): boolean {
  if (container.filePath !== selected.filePath) return false
  if (selected.start.offset === selected.end.offset) {
    return container.start.offset <= selected.start.offset &&
      (selected.start.offset < container.end.offset ||
        container.start.offset === container.end.offset)
  }
  return container.start.offset <= selected.start.offset &&
    selected.end.offset <= container.end.offset
}

function sourceRangeLength(range: SourceRange): number {
  return range.end.offset - range.start.offset
}
