// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { DocumentContext } from '@tylina/document-intelligence'

import {
  DocumentSelectionBubble,
  shouldShowPassiveDocumentSelectionSummary
} from '../../../../../packages/editor/src/document/selection-bubble'
import type {
  DocumentFunctionArgumentEditor
} from '../../../../../packages/editor/src/document/use-document-function-argument-editor'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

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

describe('Document selection bubble', () => {
  test('keeps a provider-backed function summary quiet until pointer approaches', async () => {
    await renderBubble(false)

    const bubble = container!.querySelector<HTMLElement>(
      '[data-testid="document-selection-bubble"]'
    )!
    const summary = container!.querySelector(
      '[data-testid="document-selection-summary"]'
    )
    expect(bubble.getAttribute('data-expanded')).toBe('false')
    expect(summary?.getAttribute('data-context-kind')).toBe('functionCall')
    expect(summary?.textContent).toContain('stack')
    expect(summary?.textContent).toContain('dir: ltr')
    expect(summary?.textContent).toContain('spacing: 0.5em')
    expect(summary?.textContent).toContain('2 content arguments')
    expect(container!.querySelector('[aria-label="Edit dir"]')).toBeNull()
    expect(container!.querySelector('[data-testid="document-selection-toolbar"]')).toBeNull()

    await act(async () => {
      bubble.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    })
    expect(bubble.getAttribute('data-expanded')).toBe('true')
    expect(container!.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()
  })

  test('renders pointer-established selections in their expanded state immediately', async () => {
    await renderBubble(true)

    expect(container!.querySelector('[data-testid="document-selection-bubble"]')
      ?.getAttribute('data-expanded')).toBe('true')
    expect(container!.querySelector('[data-selection-action="editSource"]')).not.toBeNull()
  })

  test('starts editing only after the user clicks a provider-backed argument', async () => {
    const onStartFunctionArgumentEdit = vi.fn().mockReturnValue(true)
    await renderBubble(true, onStartFunctionArgumentEdit)

    expect(container!.querySelector('[aria-label="Edit dir"]')).toBeNull()
    await act(async () => {
      container!.querySelector<HTMLButtonElement>(
        '[data-testid="function-argument-dir"]'
      )?.click()
    })
    expect(onStartFunctionArgumentEdit).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'named', name: 'dir', valuePreview: 'ltr' })
    )
  })

  test('edits an active inline argument draft and requests one finish', async () => {
    const context = createFunctionContext()
    const argument = context.semanticSelection!.arguments[0]
    const onChangeSourceLensDraft = vi.fn()
    const onRequestSourceLensFinish = vi.fn()
    await renderBubble(
      true,
      vi.fn().mockReturnValue(true),
      context,
      createInlineArgumentDraft(context, argument),
      {
        onChangeSourceLensDraft,
        onRequestSourceLensFinish,
        onCancelSourceLens: vi.fn()
      }
    )

    const input = container!.querySelector<HTMLInputElement>('[aria-label="Edit dir"]')!
    expect(input.value).toBe('ltr')
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set?.call(input, 'rtl')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onChangeSourceLensDraft).toHaveBeenCalledWith('rtl')
    expect(onRequestSourceLensFinish).not.toHaveBeenCalled()

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        key: 'Enter'
      }))
      await Promise.resolve()
    })
    expect(onRequestSourceLensFinish).toHaveBeenCalledOnce()
    expect(document.activeElement).not.toBe(input)
    expect(container!.querySelector('[data-testid="document-selection-summary"]'))
      .not.toBeNull()
  })

  test('keeps passive math selections quiet like ordinary body text', () => {
    const context: DocumentContext = {
      kind: 'math',
      range: createRange('/workspace/main.typ', 0, 9),
      styles: []
    }

    expect(shouldShowPassiveDocumentSelectionSummary(context, null)).toBe(false)
  })

  test('shows provider-backed table dimensions in the table summary', async () => {
    const context = createFunctionContext('table')
    await renderBubble(false, undefined, context, null, undefined, {
      kind: 'table',
      wholeSelection: true,
      tableColumns: 3,
      tableRows: 4
    })

    const summary = container!.querySelector('[data-testid="document-selection-summary"]')
    expect(summary?.getAttribute('data-context-kind')).toBe('table')
    expect(summary?.textContent).toContain('columns: 3')
    expect(summary?.textContent).toContain('rows: 4')
  })

  test('adds and removes provider-backed named arguments only in the expanded state', async () => {
    const context = createFunctionContext()
    const editor: DocumentFunctionArgumentEditor = {
      start: vi.fn().mockReturnValue(true),
      remove: vi.fn().mockResolvedValue(true),
      insertNamed: vi.fn().mockResolvedValue(true)
    }
    await renderBubble(
      true,
      undefined,
      context,
      null,
      undefined,
      null,
      editor
    )

    const removeDir = container!.querySelector<HTMLButtonElement>(
      '[aria-label="Remove dir"]'
    )!
    expect(removeDir).not.toBeNull()
    await act(async () => {
      removeDir.click()
      await Promise.resolve()
    })
    expect(editor.remove).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'named', name: 'dir' })
    )

    await act(async () => {
      container!.querySelector<HTMLButtonElement>(
        '[aria-label="Add parameter"]'
      )?.click()
    })
    const name = container!.querySelector<HTMLInputElement>('[aria-label="Name"]')!
    const value = container!.querySelector<HTMLInputElement>('[aria-label="Value"]')!
    await changeInput(name, 'gutter')
    await changeInput(value, '1em')
    await act(async () => {
      value.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        key: 'Enter'
      }))
      await Promise.resolve()
    })
    expect(editor.insertNamed).toHaveBeenCalledWith('gutter', '1em')
    expect(container!.querySelector('[aria-label="Name"]')).toBeNull()
    expect(container!.querySelector('[data-testid="document-selection-toolbar"]')).not.toBeNull()
  })
})

async function renderBubble(
  actionsAvailable: boolean,
  onStartFunctionArgumentEdit?: (
    argument: NonNullable<DocumentContext['semanticSelection']>['arguments'][number],
  ) => boolean,
  context: DocumentContext = createFunctionContext(),
  inlineArgumentDraft: SourceLensDraft | null = null,
  draftActions?: {
    onChangeSourceLensDraft: (value: string) => void
    onRequestSourceLensFinish: () => void
    onCancelSourceLens: () => void
  },
  selectedVisualStructure: {
    kind: 'table' | 'mermaid'
    wholeSelection: boolean
    tableColumns?: number
    tableRows?: number
  } | null = null,
  functionArgumentEditorOverride?: DocumentFunctionArgumentEditor
): Promise<void> {
  const functionArgumentEditor: DocumentFunctionArgumentEditor | undefined =
    functionArgumentEditorOverride ??
    (onStartFunctionArgumentEdit
      ? {
          start: onStartFunctionArgumentEdit,
          remove: vi.fn().mockResolvedValue(true),
          insertNamed: vi.fn().mockResolvedValue(true)
        }
      : undefined)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <div className="documentSurface">
        <div>
          <DocumentSelectionBubble
            anchorBox={{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }}
            selectionBoxes={[{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }]}
            pageSize={{ width: 100, height: 100 }}
            actionsAvailable={actionsAvailable}
            showSummary
            selectedVisualStructure={selectedVisualStructure}
            context={context}
            inlineArgumentDraft={inlineArgumentDraft}
            functionArgumentEditor={functionArgumentEditor}
            onChangeSourceLensDraft={draftActions?.onChangeSourceLensDraft}
            onRequestSourceLensFinish={draftActions?.onRequestSourceLensFinish}
            onCancelSourceLens={draftActions?.onCancelSourceLens}
            onFormat={vi.fn()}
            onTextColor={vi.fn()}
            onBlockCommand={vi.fn()}
            canShrinkSelection={false}
            onExpandSelection={vi.fn()}
            onShrinkSelection={vi.fn()}
            onOpenSourceLens={vi.fn()}
            onOpenTableEditor={vi.fn()}
            onOpenMermaidEditor={vi.fn()}
          />
        </div>
      </div>
    )
  })
}

async function changeInput(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function createFunctionContext(callee = 'stack'): DocumentContext {
  const filePath = '/workspace/main.typ'
  const range = {
    filePath,
    start: { path: filePath, line: 0, column: 0, offset: 0 },
    end: { path: filePath, line: 0, column: 54, offset: 54 }
  }
  const argument = (
    kind: 'named' | 'content',
    preview: string,
    start: number,
    end: number,
    name?: string
  ) => ({
    kind,
    ...(name ? { name } : {}),
    preview,
    truncated: false,
    valuePreview: kind === 'named'
      ? preview.slice(preview.indexOf(':') + 1).trim()
      : preview,
    valueTruncated: false,
    range: {
      filePath,
      start: { path: filePath, line: 0, column: start, offset: start },
      end: { path: filePath, line: 0, column: end, offset: end }
    },
    valueRange: {
      filePath,
      start: { path: filePath, line: 0, column: start, offset: start },
      end: { path: filePath, line: 0, column: end, offset: end }
    }
  })
  return {
    kind: 'paragraph',
    range,
    styles: [],
    semanticSelection: {
      kind: 'functionCall',
      callee,
      arguments: [
        argument('named', 'dir: ltr', 7, 15, 'dir'),
        argument('named', 'spacing: 0.5em', 17, 31, 'spacing'),
        argument('content', '[One]', 33, 38),
        argument('content', '[Two]', 40, 45)
      ]
    }
  }
}

function createInlineArgumentDraft(
  context: DocumentContext,
  argument: NonNullable<DocumentContext['semanticSelection']>['arguments'][number]
): SourceLensDraft {
  return {
    sessionId: 1,
    range: argument.valueRange,
    ownerRange: context.range,
    value: argument.valuePreview,
    originalValue: argument.valuePreview,
    anchorBoxes: [{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }],
    sourceRevision: 0,
    languageVersion: 1,
    presentation: 'inline-function-argument'
  }
}

function createRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, line: 0, column: start, offset: start },
    end: { path: filePath, line: 0, column: end, offset: end }
  }
}
