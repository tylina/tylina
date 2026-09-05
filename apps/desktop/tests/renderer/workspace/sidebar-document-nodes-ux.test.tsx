// @vitest-environment happy-dom

import { act } from 'react'
import type { ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import { DocumentNodesTree } from '../../../../../packages/editor/src/workspace/document-nodes'
import {
  collectInitiallyExpandedNodeIds,
  documentNodeDropPosition
} from '../../../../../packages/editor/src/workspace/document-node-tree-model'
import {
  documentNodeDragScrollDelta
} from '../../../../../packages/editor/src/workspace/use-document-node-drag-auto-scroll'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null
const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'scrollIntoView'
)

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
  vi.restoreAllMocks()
  if (originalScrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
  } else {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  }
})

describe('workspace Nodes interaction resilience', () => {
  test('starts call arguments collapsed while keeping structural roots expanded', () => {
    const filePath = '/workspace/main.typ'
    const range = createRange(filePath, 0, 1, 0)
    const call = createNode({
      id: 'call',
      kind: 'code',
      preview: '#stack(..)',
      range,
      children: [createNode({
        id: 'call.arg',
        kind: 'argument',
        preview: '[A]',
        range
      })]
    })
    const list = createNode({
      id: 'list',
      kind: 'bulletItem',
      preview: '- Parent',
      range,
      children: [createNode({
        id: 'list.child',
        kind: 'bulletItem',
        preview: '- Child',
        range
      })]
    })

    expect(collectInitiallyExpandedNodeIds([call, list])).toEqual(new Set(['list']))
  })

  test('reserves content row edges for sibling drops and its center for nesting', () => {
    const input = {
      canMoveAsSibling: true,
      canMoveInside: true,
      top: 100,
      height: 40
    }
    expect(documentNodeDropPosition({ ...input, clientY: 101 })).toBe('before')
    expect(documentNodeDropPosition({ ...input, clientY: 120 })).toBe('inside')
    expect(documentNodeDropPosition({ ...input, clientY: 139 })).toBe('after')
    expect(documentNodeDropPosition({
      ...input,
      canMoveInside: false,
      clientY: 139
    })).toBe('after')
    expect(documentNodeDropPosition({
      ...input,
      canMoveAsSibling: false,
      clientY: 139
    })).toBe('inside')
  })

  test('computes immediate proportional edge scrolling without a hover delay', () => {
    expect(documentNodeDragScrollDelta({ clientY: 100, top: 100, bottom: 300 })).toBe(-16)
    expect(documentNodeDragScrollDelta({ clientY: 140, top: 100, bottom: 300 })).toBe(-3)
    expect(documentNodeDragScrollDelta({ clientY: 200, top: 100, bottom: 300 })).toBe(0)
    expect(documentNodeDragScrollDelta({ clientY: 260, top: 100, bottom: 300 })).toBe(3)
    expect(documentNodeDragScrollDelta({ clientY: 300, top: 100, bottom: 300 })).toBe(16)
    expect(documentNodeDragScrollDelta({ clientY: 301, top: 100, bottom: 300 })).toBe(0)
  })

  test('auto-scrolls a long node tree while dragging near an edge and stops on drag end', async () => {
    const frames = installAnimationFrameQueue()
    const filePath = '/workspace/main.typ'
    const source = Array.from({ length: 12 }, (_, index) => `Paragraph ${index}`).join('\n')
    const nodes = createFlatNodes(filePath, source, 12)
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <DocumentNodesTree {...createTreeProps(nodes, filePath, source)} />
    ))

    const tree = container.querySelector<HTMLElement>('.documentNodesTree')!
    Object.defineProperties(tree, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 1600 }
    })
    tree.getBoundingClientRect = () => DOMRect.fromRect({
      x: 0,
      y: 100,
      width: 280,
      height: 200
    })
    const sourceGrip = container.querySelector<HTMLElement>(
      '[data-document-node-id="node-0"] .documentNodeGrip'
    )!
    const targetRow = container.querySelector<HTMLElement>(
      '[data-document-node-id="node-8"]'
    )!
    targetRow.getBoundingClientRect = () => DOMRect.fromRect({
      x: 0,
      y: 266,
      width: 280,
      height: 32
    })
    const dataTransfer = new DataTransfer()

    act(() => sourceGrip.dispatchEvent(new DragEvent('dragstart', {
      bubbles: true,
      dataTransfer
    })))
    const dragOver = new DragEvent('dragover', {
      bubbles: true,
      dataTransfer
    })
    Object.defineProperty(dragOver, 'clientY', { value: 298 })
    act(() => targetRow.dispatchEvent(dragOver))
    expect(frames.pending()).toBe(1)

    act(() => frames.flush())
    expect(tree.scrollTop).toBe(16)
    act(() => frames.flush())
    expect(tree.scrollTop).toBe(32)

    act(() => sourceGrip.dispatchEvent(new DragEvent('dragend', { bubbles: true })))
    expect(frames.pending()).toBe(0)
    act(() => frames.flush())
    expect(tree.scrollTop).toBe(32)
  })

  test('selects, expands, and reveals a replacement node after opaque IDs change', async () => {
    const frames = installAnimationFrameQueue()
    const scrolledElements: HTMLElement[] = []
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: HTMLElement): void {
        scrolledElements.push(this)
      }
    })
    const filePath = '/workspace/main.typ'
    const source = '- Parent\n  - Child\n    - Leaf'
    const oldTree = createNestedNodes(filePath, source, 4, 'old')
    const nextTree = createNestedNodes(filePath, source, 5, 'next')
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <DocumentNodesTree
        {...createTreeProps(oldTree.nodes, filePath, source, {
          sourceRevision: 4,
          selectedSourceRange: oldTree.leaf.range
        })}
      />
    ))
    act(() => frames.flushAll())
    scrolledElements.length = 0

    await act(async () => root?.render(
      <DocumentNodesTree
        {...createTreeProps(nextTree.nodes, filePath, source, {
          sourceRevision: 5,
          selectedSourceRange: nextTree.leaf.range
        })}
      />
    ))

    const outer = container.querySelector<HTMLElement>(
      '[data-document-node-id="next.outer"]'
    )!
    const middle = container.querySelector<HTMLElement>(
      '[data-document-node-id="next.middle"]'
    )!
    const leaf = container.querySelector<HTMLElement>(
      '[data-document-node-id="next.leaf"]'
    )!
    expect(outer.parentElement?.getAttribute('aria-expanded')).toBe('true')
    expect(middle.parentElement?.getAttribute('aria-expanded')).toBe('true')
    expect(leaf.getAttribute('data-selected')).toBe('true')

    act(() => frames.flushAll())
    expect(scrolledElements).toContain(leaf)
  })

  test('coalesces rapid hover across a 1,200-node document to the latest node', async () => {
    const frames = installAnimationFrameQueue()
    const filePath = '/workspace/main.typ'
    const source = Array.from({ length: 1200 }, (_, index) => `Paragraph ${index}`).join('\n')
    const nodes = createFlatNodes(filePath, source, 1200)
    const onPreview = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <DocumentNodesTree
        {...createTreeProps(nodes, filePath, source, { onPreview })}
      />
    ))
    expect(container.querySelectorAll('[data-document-node-id]')).toHaveLength(1200)
    onPreview.mockClear()

    const rows = Array.from(
      container.querySelectorAll<HTMLElement>('[data-document-node-id]')
    )
    act(() => {
      for (const row of rows.slice(0, 400)) {
        row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      }
    })
    expect(frames.pending()).toBe(1)
    expect(onPreview).not.toHaveBeenCalled()

    act(() => frames.flush())
    expect(onPreview).toHaveBeenCalledOnce()
    expect(onPreview).toHaveBeenLastCalledWith(nodes[399]?.range)
  })
})

type TreeProps = ComponentProps<typeof DocumentNodesTree>

function createTreeProps(
  nodes: DocumentNode[],
  filePath: string,
  source: string,
  overrides: Partial<TreeProps> = {}
): TreeProps {
  return {
    nodes,
    filePath,
    source,
    sourceRevision: 0,
    selectedSourceRange: null,
    onNavigate: vi.fn(),
    onPreview: vi.fn(),
    onCopy: vi.fn(),
    onOpenInLens: vi.fn(async () => ({ status: 'unavailable' as const })),
    onPreviewMove: vi.fn(async () => undefined),
    onCancelMovePreview: vi.fn(),
    onMove: vi.fn(async () => ({ status: 'noop' as const })),
    onChangeHierarchy: vi.fn(async () => ({ status: 'noop' as const })),
    onDuplicateBelow: vi.fn(async () => ({ status: 'noop' as const })),
    onInsertBelow: vi.fn(async () => ({ status: 'noop' as const })),
    ...overrides
  }
}

function createFlatNodes(
  filePath: string,
  source: string,
  count: number
): DocumentNode[] {
  let offset = 0
  return Array.from({ length: count }, (_, index) => {
    const preview = `Paragraph ${index}`
    const start = offset
    const end = start + preview.length
    offset = end + (end < source.length ? 1 : 0)
    return createNode({
      id: `node-${index}`,
      preview,
      range: createRange(filePath, start, end, index)
    })
  })
}

function createNestedNodes(
  filePath: string,
  source: string,
  sourceRevision: number,
  prefix: string
): { nodes: DocumentNode[]; leaf: DocumentNode } {
  const leaf = createNode({
    id: `${prefix}.leaf`,
    preview: '- Leaf',
    sourceRevision,
    moveScope: `${prefix}.middle.body`,
    range: createRange(filePath, source.indexOf('- Leaf'), source.length, 2)
  })
  const middle = createNode({
    id: `${prefix}.middle`,
    preview: '- Child',
    sourceRevision,
    moveScope: `${prefix}.outer.body`,
    range: createRange(filePath, source.indexOf('- Child'), source.length, 1),
    children: [leaf]
  })
  return {
    leaf,
    nodes: [createNode({
      id: `${prefix}.outer`,
      preview: '- Parent',
      sourceRevision,
      range: createRange(filePath, 0, source.length, 0),
      children: [middle]
    })]
  }
}

function createNode({
  id,
  kind = 'paragraph',
  preview,
  range,
  children = [],
  sourceRevision = 0,
  moveScope = 'root'
}: {
  id: string
  kind?: DocumentNode['kind']
  preview: string
  range: SourceRange
  children?: DocumentNode[]
  sourceRevision?: number
  moveScope?: string
}): DocumentNode {
  return {
    id,
    sourceRevision,
    kind,
    preview,
    range,
    children,
    movable: true,
    duplicable: true,
    insertableBelow: true,
    moveScope
  }
}

function createRange(
  filePath: string,
  start: number,
  end: number,
  line: number
): SourceRange {
  return {
    filePath,
    start: { path: filePath, line, column: 0, offset: start },
    end: { path: filePath, line, column: end - start, offset: end }
  }
}

function installAnimationFrameQueue(): {
  pending(): number
  flush(): void
  flushAll(): void
} {
  let nextId = 0
  const callbacks = new Map<number, FrameRequestCallback>()
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = ++nextId
    callbacks.set(id, callback)
    return id
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    callbacks.delete(id)
  })
  const flush = (): void => {
    const current = [...callbacks.entries()]
    callbacks.clear()
    for (const [, callback] of current) callback(performance.now())
  }
  return {
    pending: () => callbacks.size,
    flush,
    flushAll() {
      let remaining = 20
      while (callbacks.size > 0 && remaining > 0) {
        flush()
        remaining -= 1
      }
    }
  }
}
