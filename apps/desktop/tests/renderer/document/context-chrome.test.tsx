// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'
import type { DocumentLinkEditorTarget } from '../../../../../packages/editor/src/document/use-document-link-editor'
import type { DocumentContextChromeTarget } from '../../../../../packages/editor/src/document/use-document-context-chrome'
import type { EditorState } from '../../../../../packages/editor/src/editor/state'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Document context chrome', () => {
  test('replaces the whitespace hint with a blank-line insert button near the pointer', async () => {
    const onOpenQuickInsert = vi.fn()
    await renderPreview({
      documentWhitespaceHint: { kind: 'blank-lines', count: 1, label: '↵' },
      selectedRenderedPositions: [
        { pageIndex: 0, x: 40, y: 50, height: 12, kind: 'text' }
      ],
      onOpenQuickInsert
    })
    expect(container!.querySelector('[data-testid="source-whitespace-hint"]')).not.toBeNull()
    expect(container!.querySelector('[data-testid="document-blank-line-insert"]')).toBeNull()

    await movePointerToPage(40, 50)

    expect(container!.querySelector('[data-testid="source-whitespace-hint"]')).toBeNull()
    const insert = container!.querySelector<HTMLButtonElement>(
      '[data-testid="document-blank-line-insert"]'
    )!
    expect(insert).not.toBeNull()
    expect(insert.getAttribute('data-visible')).toBe('true')
    expect(insert.tabIndex).toBe(0)
    expect(insert.getAttribute('aria-hidden')).toBe('false')
    await click(insert)
    expect(onOpenQuickInsert).toHaveBeenCalledWith('blank-line')

    await act(async () => {
      container!.querySelector('.documentSurface')?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' })
      )
    })
    expect(container!.querySelector('[data-testid="document-blank-line-insert"]')
      ?.getAttribute('data-visible')).toBe('false')
    expect(container!.querySelector<HTMLButtonElement>(
      '[data-testid="document-blank-line-insert"]'
    )?.tabIndex).toBe(-1)
    expect(container!.querySelector('[data-testid="document-blank-line-insert"]')
      ?.getAttribute('aria-hidden')).toBe('true')
    expect(container!.querySelector('[data-testid="source-whitespace-hint"]')).toBeNull()
    await finishChromeExit()
    expect(container!.querySelector('[data-testid="document-blank-line-insert"]')).toBeNull()
    expect(container!.querySelector('[data-testid="source-whitespace-hint"]')).not.toBeNull()
  })

  test('keeps the blank-line insert affordance when whitespace decoration is off', async () => {
    await renderPreview({
      documentWhitespaceHint: { kind: 'blank-lines', count: 1, label: '↵' },
      whitespaceHintDisplay: null,
      selectedRenderedPositions: [
        { pageIndex: 0, x: 40, y: 50, height: 12, kind: 'text' }
      ]
    })

    expect(container!.querySelector('[data-testid="source-whitespace-hint"]')).toBeNull()
    await movePointerToPage(40, 50)
    expect(container!.querySelector('[data-testid="document-blank-line-insert"]')).not.toBeNull()
  })

  test('shows provider-owned block state after pointer movement and hides it on keyboard input', async () => {
    const onBlockCommand = vi.fn()
    await renderPreview({
      hoverContextTarget: createParagraphTarget(),
      onBlockCommand
    })
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')).toBeNull()

    await movePointerToPage(45, 34)
    const handle = container!.querySelector('[data-testid="document-block-context-handle"]')
    expect(handle).not.toBeNull()
    expect(handle?.getAttribute('data-visible')).toBe('true')
    expect(handle?.getAttribute('aria-hidden')).toBe('false')
    expect((handle as HTMLElement).inert).toBe(false)
    expect(handle?.textContent).toContain('T')
    expect(handle?.querySelector('.documentBlockTypeDisclosure')).toBeNull()
    expect((handle as HTMLElement).style.left).toBe('calc(30% - 10%)')
    expect((handle as HTMLElement).style.top).toBe('24%')

    await act(async () => {
      container!.querySelector('.documentSurface')?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' })
      )
    })
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')
      ?.getAttribute('data-visible')).toBe('false')
    expect(container!.querySelector<HTMLElement>('[data-testid="document-block-context-handle"]')
      ?.inert).toBe(true)
    await finishChromeExit()
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')).toBeNull()
  })

  test('shows a caret-owned block only near its paragraph without changing the target', async () => {
    const onPageHover = vi.fn()
    await renderPreview({
      hoverContextTarget: createParagraphTarget('caret'),
      onPageHover
    })

    await movePointerToPage(90, 90)
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')).toBeNull()

    await movePointerToPage(45, 34)
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')).not.toBeNull()

    await movePointerToPage(90, 90)
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')
      ?.getAttribute('data-visible')).toBe('false')
    await finishChromeExit()
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')).toBeNull()
    expect(onPageHover).toHaveBeenCalledTimes(3)
  })

  test('opens the complete source-backed block menu and routes captured-range actions', async () => {
    const onBlockCommand = vi.fn()
    const onBlockAction = vi.fn()
    const target = createParagraphTarget()
    await renderPreview({ hoverContextTarget: target, onBlockCommand, onBlockAction })
    await movePointerToPage(45, 34)

    await click(container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!)
    const menu = container!.querySelector<HTMLElement>('[data-testid="document-block-context-menu"]')!
    expect(menu).not.toBeNull()
    expect(menu.querySelectorAll('[data-block-command]')).toHaveLength(10)
    expect(
      menu.querySelector('[data-block-command="setParagraph"]')?.getAttribute('aria-checked')
    ).toBe('true')
    expect(menu.querySelector('[data-block-action="editSource"]')?.textContent)
      .toContain('Edit block source')

    await click(menu.querySelector<HTMLButtonElement>('[data-block-command="setTermList"]')!)
    expect(onBlockCommand).toHaveBeenCalledWith('setTermList', target)

    await click(container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!)
    for (const action of ['editSource', 'copy', 'cut', 'delete', 'insertBelow'] as const) {
      await click(
        container!.querySelector<HTMLButtonElement>(`[data-block-action="${action}"]`)!
      )
      expect(onBlockAction).toHaveBeenCalledWith(action, target)
      if (action !== 'insertBelow') {
        await click(container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!)
      }
    }
  })

  test('pins only an expanded block menu until outside click or window blur', async () => {
    const onPageHover = vi.fn()
    const onClearHoverContext = vi.fn()
    await renderPreview({
      hoverContextTarget: createParagraphTarget('caret'),
      onPageHover,
      onClearHoverContext
    })
    await movePointerToPage(45, 34)
    expect(onPageHover).toHaveBeenCalledTimes(1)

    await click(container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!)
    expect(container!.querySelector('[data-testid="document-block-context-menu"]')).not.toBeNull()

    await movePointerToPage(90, 90)
    container!.querySelector('.documentSurface')?.dispatchEvent(
      new PointerEvent('pointerleave', { bubbles: true })
    )
    expect(onPageHover).toHaveBeenCalledTimes(1)
    expect(onClearHoverContext).not.toHaveBeenCalled()
    expect(container!.querySelector('[data-testid="document-block-context-menu"]')).not.toBeNull()

    await act(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    })
    expect(onClearHoverContext).toHaveBeenCalledTimes(1)
    expect(container!.querySelector('[data-testid="document-block-context-menu"]')).toBeNull()
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')
      ?.getAttribute('data-visible')).toBe('false')
    await finishChromeExit()
    expect(container!.querySelector('[data-testid="document-block-context-handle"]')).toBeNull()

    await movePointerToPage(45, 34)
    await click(container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!)
    expect(container!.querySelector('[data-testid="document-block-context-menu"]')).not.toBeNull()
    await act(async () => window.dispatchEvent(new Event('blur')))
    expect(onClearHoverContext).toHaveBeenCalledTimes(2)
    expect(container!.querySelector('[data-testid="document-block-context-menu"]')).toBeNull()
  })

  test('reveals the current caret link locally and keeps its compact editor open off target', async () => {
    const onCommitLinkEdit = vi.fn().mockResolvedValue(true)
    await renderPreview({
      linkEditorTarget: createLinkTarget(),
      onCommitLinkEdit
    })

    await movePointerToPage(90, 90)
    expect(container!.querySelector('[data-testid="document-link-edit-button"]')).toBeNull()

    await movePointerToPage(50, 34)
    const editButton = container!.querySelector<HTMLButtonElement>(
      '[data-testid="document-link-edit-button"]'
    )!
    expect(editButton).not.toBeNull()
    expect(editButton.tabIndex).toBe(0)
    expect(editButton.getAttribute('aria-hidden')).toBe('false')
    await click(editButton)
    expect(container!.querySelector('[data-testid="document-link-editor"]')).not.toBeNull()

    await movePointerToPage(90, 90)
    container!.querySelector('.documentSurface')?.dispatchEvent(
      new PointerEvent('pointerleave', { bubbles: true })
    )
    expect(container!.querySelector('[data-testid="document-link-editor"]')).not.toBeNull()

    await setInputValue('[data-testid="document-link-title"]', 'Typst docs')
    await setInputValue('[data-testid="document-link-destination"]', 'https://typst.app/docs')
    await click(container!.querySelector<HTMLButtonElement>('[data-testid="document-link-apply"]')!)
    expect(onCommitLinkEdit).toHaveBeenCalledWith({
      destinationKind: 'url',
      destination: 'https://typst.app/docs',
      title: 'Typst docs'
    })
    expect(container!.querySelector('[data-testid="document-link-editor"]')).toBeNull()
    const hiddenEditButton = container!.querySelector<HTMLButtonElement>(
      '[data-testid="document-link-edit-button"]'
    )
    expect(hiddenEditButton?.tabIndex).toBe(-1)
    expect(hiddenEditButton?.getAttribute('aria-hidden')).toBe('true')
  })
})

async function renderPreview({
  documentWhitespaceHint = null,
  whitespaceHintDisplay = 'symbol',
  selectedRenderedPositions = [],
  hoverContextTarget = null,
  onOpenQuickInsert = vi.fn(),
  onBlockCommand = vi.fn(),
  onBlockAction = vi.fn(),
  linkEditorTarget = null,
  onCommitLinkEdit = vi.fn(),
  onPageHover = vi.fn(),
  onClearHoverContext = vi.fn()
}: {
  documentWhitespaceHint?: { kind: 'blank-lines'; count: number; label: string } | null
  whitespaceHintDisplay?: Parameters<typeof PreviewPane>[0]['whitespaceHintDisplay']
  selectedRenderedPositions?: EditorState['selectedRenderedPositions']
  hoverContextTarget?: DocumentContextChromeTarget | null
  onOpenQuickInsert?: () => void
  onBlockCommand?: (command: Parameters<NonNullable<Parameters<typeof PreviewPane>[0]['onBlockCommand']>>[0]) => void
  onBlockAction?: NonNullable<Parameters<typeof PreviewPane>[0]['onBlockAction']>
  linkEditorTarget?: DocumentLinkEditorTarget | null
  onCommitLinkEdit?: (model: Parameters<NonNullable<Parameters<typeof PreviewPane>[0]['onCommitLinkEdit']>>[0]) => Promise<boolean>
  onPageHover?: NonNullable<Parameters<typeof PreviewPane>[0]['onPageHover']>
  onClearHoverContext?: NonNullable<Parameters<typeof PreviewPane>[0]['onClearHoverContext']>
} = {}): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <PreviewPane
        svgPages={[{
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }]}
        documentWhitespaceHint={documentWhitespaceHint}
        whitespaceHintDisplay={whitespaceHintDisplay}
        selectedRenderedPositions={selectedRenderedPositions}
        selectedRenderedSelectionBoxes={[]}
        sourceLensDraft={null}
        canCommitSourceLensDraft={false}
        canOpenSourceLens={false}
        sourceLensLanguageContext={null}
        isSourceLensLanguageServiceDocumentSynced={false}
        sourceEditorLanguageServiceSession={null}
        sourceEditorDiagnosticMarkers={[]}
        previewKind="typst"
        compileStatus="success"
        compileError={null}
        contextChromeEnabled
        hoverContextTarget={hoverContextTarget}
        onPageHover={onPageHover}
        onClearHoverContext={onClearHoverContext}
        onBlockCommand={onBlockCommand}
        onBlockAction={onBlockAction}
        linkEditorTarget={linkEditorTarget}
        onCommitLinkEdit={onCommitLinkEdit}
        onOpenQuickInsert={onOpenQuickInsert}
      />
    )
  })
  const page = container.querySelector<HTMLElement>('.typstPage')!
  page.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 100,
    bottom: 100,
    width: 100,
    height: 100,
    toJSON: () => undefined
  })
}

async function movePointerToPage(x: number, y: number): Promise<void> {
  await act(async () => {
    container!.querySelector('.typstPage')?.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      buttons: 0,
      clientX: x,
      clientY: y
    }))
  })
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
  })
}

async function setInputValue(selector: string, value: string): Promise<void> {
  await act(async () => {
    const input = container!.querySelector<HTMLInputElement>(selector)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  })
}

async function finishChromeExit(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 150))
  })
}

function createParagraphTarget(
  activation: DocumentContextChromeTarget['activation'] = 'hover'
): DocumentContextChromeTarget {
  const filePath = '/workspace/main.typ'
  const range = {
    filePath,
    start: { path: filePath, offset: 0, line: 0, column: 0 },
    end: { path: filePath, offset: 9, line: 0, column: 9 }
  }
  return {
    activation,
    context: { kind: 'paragraph', range, styles: [] },
    triggerRange: range,
    sourceRevision: 1,
    renderGeneration: 1,
    boxes: [{ pageIndex: 0, x: 30, y: 30, width: 45, height: 12 }]
  }
}

function createLinkTarget(): DocumentLinkEditorTarget {
  const filePath = '/workspace/main.typ'
  const range = {
    filePath,
    start: { path: filePath, offset: 0, line: 0, column: 0 },
    end: { path: filePath, offset: 37, line: 0, column: 37 }
  }
  return {
    inspection: {
      model: {
        destinationKind: 'url',
        destination: 'https://example.com',
        title: 'Example'
      },
      range
    },
    boxes: [{ pageIndex: 0, x: 30, y: 30, width: 30, height: 8 }],
    workspace: {
      rootPath: '/workspace',
      mainFilePath: filePath,
      files: {},
      resources: {},
      sourceRevision: 1,
      renderGeneration: 1
    },
    expectedSource: '#link("https://example.com")[Example]',
    expectedRevision: 1,
    inspectionKey: '/workspace:1:1:/workspace/main.typ:32'
  }
}
