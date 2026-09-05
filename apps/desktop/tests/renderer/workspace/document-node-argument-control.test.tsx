// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import {
  DocumentNodeSelectControl,
  type DocumentNodeArgumentEditing
} from '../../../../../packages/editor/src/workspace/document-node-argument-control'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('document node argument control', () => {
  test('keeps single-click navigation and opens inline editing on double-click', async () => {
    vi.useFakeTimers()
    const node = createArgumentNode()
    const editing = createEditing(null)
    const onNavigate = vi.fn()
    try {
      await renderControl(node, editing, onNavigate)
      const control = container!.querySelector<HTMLButtonElement>('.documentNodeSelect')!

      act(() => control.dispatchEvent(new MouseEvent('click', {
        bubbles: true,
        detail: 1
      })))
      expect(onNavigate).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(300))
      expect(onNavigate).toHaveBeenCalledWith(node)

      onNavigate.mockClear()
      act(() => {
        control.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
        control.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
        control.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }))
        vi.advanceTimersByTime(300)
      })
      expect(onNavigate).not.toHaveBeenCalled()
      expect(editing.open).toHaveBeenCalledWith(node)
    } finally {
      vi.useRealTimers()
    }
  })

  test('edits the active draft and finishes it through blur or Enter', async () => {
    const node = createArgumentNode()
    const editing = createEditing(createDraft(node, '0.5em'))
    const onNavigate = vi.fn()
    const onRowKeyDown = vi.fn()
    await renderControl(node, editing, onNavigate, onRowKeyDown)
    const input = container!.querySelector<HTMLInputElement>(
      '[data-node-argument-input]'
    )!

    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(input.value.length)

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(input, '1em')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(editing.change).toHaveBeenCalledWith('1em')

    act(() => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      bubbles: true
    })))
    expect(onRowKeyDown).not.toHaveBeenCalled()

    act(() => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true
    })))
    expect(editing.finish).toHaveBeenCalledOnce()
    expect(onNavigate).not.toHaveBeenCalled()
  })

  test('cancels with Escape without requesting a finish', async () => {
    const node = createArgumentNode()
    const editing = createEditing(createDraft(node, '0.5em'))
    await renderControl(node, editing, vi.fn())
    const input = container!.querySelector<HTMLInputElement>(
      '[data-node-argument-input]'
    )!

    act(() => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true
    })))

    expect(editing.cancel).toHaveBeenCalledOnce()
    expect(editing.finish).not.toHaveBeenCalled()
  })
})

async function renderControl(
  node: DocumentNode,
  editing: DocumentNodeArgumentEditing,
  onNavigate: (node: DocumentNode) => void,
  onRowKeyDown = () => undefined
): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(
    <div onKeyDown={onRowKeyDown}>
      <DocumentNodeSelectControl
        node={node}
        nodeName={node.preview}
        editing={editing}
        onNavigate={onNavigate}
      />
    </div>
  ))
}

function createEditing(draft: SourceLensDraft | null): DocumentNodeArgumentEditing {
  return {
    draft,
    open: vi.fn(() => ({ status: 'opened' as const })),
    change: vi.fn(),
    finish: vi.fn(),
    cancel: vi.fn()
  }
}

function createArgumentNode(): DocumentNode {
  const filePath = '/untitled/main.typ'
  const range = createRange(filePath, 7, 21)
  const valueRange = createRange(filePath, 16, 21)
  return {
    id: 'argument:spacing',
    sourceRevision: 1,
    moveScope: 'args',
    kind: 'argument',
    preview: 'spacing: 0.5em',
    argument: {
      kind: 'named',
      name: 'spacing',
      preview: 'spacing: 0.5em',
      truncated: false,
      valuePreview: '0.5em',
      valueTruncated: false,
      range,
      valueRange
    },
    range,
    movable: false,
    duplicable: false,
    insertableBelow: false,
    children: []
  }
}

function createDraft(node: DocumentNode, value: string): SourceLensDraft {
  return {
    range: node.argument!.valueRange,
    ownerRange: node.range,
    value,
    originalValue: '0.5em',
    anchorBoxes: [],
    sourceRevision: node.sourceRevision,
    presentation: 'inline-function-argument'
  }
}

function createRange(filePath: string, start: number, end: number): SourceRange {
  return {
    filePath,
    start: { path: filePath, line: 0, column: start, offset: start },
    end: { path: filePath, line: 0, column: end, offset: end }
  }
}
