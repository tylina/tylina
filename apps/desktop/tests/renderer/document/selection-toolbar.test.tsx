// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import {
  DocumentSelectionToolbar,
  type SelectionFormatCommand
} from '../../../src/renderer/src/document/selection-toolbar'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Document selection toolbar', () => {
  test('routes formatting and source editing without letting pointer input reach the page', async () => {
    const onFormat = vi.fn()
    const onOpenSourceLens = vi.fn()
    const parentPointerDown = vi.fn()
    await renderToolbar({ onFormat, onOpenSourceLens, parentPointerDown })

    const strong = container!.querySelector<HTMLButtonElement>('[data-selection-action="toggleStrong"]')!
    const source = container!.querySelector<HTMLButtonElement>('[data-testid="source-lens-button"]')!

    await click(strong)
    await click(source)

    expect(onFormat).toHaveBeenCalledWith('toggleStrong')
    expect(onOpenSourceLens).toHaveBeenCalledTimes(1)
    expect(parentPointerDown).not.toHaveBeenCalled()
  })

  test('only exposes the visual table action for a provider-confirmed table', async () => {
    const onOpenTableEditor = vi.fn()
    await renderToolbar({ onOpenTableEditor, selectedVisualStructure: null })
    expect(container!.querySelector('[data-selection-action="editTable"]')).toBeNull()

    await act(async () => {
      root?.render(createToolbar({
        onOpenTableEditor,
        selectedVisualStructure: { kind: 'table', wholeSelection: true }
      }))
    })
    const table = container!.querySelector<HTMLButtonElement>('[data-selection-action="editTable"]')!
    await click(table)
    expect(onOpenTableEditor).toHaveBeenCalledTimes(1)
  })

  test('keeps inline formatting beside the table action for text selected inside a table', async () => {
    await renderToolbar({
      selectedVisualStructure: { kind: 'table', wholeSelection: false }
    })

    expect(container!.querySelector('[data-selection-action="toggleStrong"]')).not.toBeNull()
    expect(container!.querySelector('[data-selection-action="toggleEmphasis"]')).not.toBeNull()
    expect(container!.querySelector('[data-selection-action="editTable"]')).not.toBeNull()
  })

  test('exposes the Mermaid editor only for a provider-confirmed Mermaid diagram', async () => {
    const onOpenMermaidEditor = vi.fn()
    await renderToolbar({
      onOpenMermaidEditor,
      selectedVisualStructure: { kind: 'mermaid', wholeSelection: true }
    })
    const mermaid = container!.querySelector<HTMLButtonElement>('[data-selection-action="editMermaid"]')!
    await click(mermaid)
    expect(onOpenMermaidEditor).toHaveBeenCalledTimes(1)
    expect(container!.querySelector('[data-selection-action="toggleStrong"]')).toBeNull()
  })

  test('shows provider-confirmed style state and routes exact block type commands', async () => {
    const onBlockCommand = vi.fn()
    await renderToolbar({
      context: createContext('heading', ['strong'], 2),
      onBlockCommand
    })

    expect(
      container!.querySelector('[data-selection-action="toggleStrong"]')
        ?.getAttribute('data-active')
    ).toBe('true')
    const blockType = container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!
    expect(blockType.textContent).toContain('H2')
    expect(blockType.querySelector('.documentBlockTypeDisclosure')).not.toBeNull()
    await click(blockType)
    const paragraph = Array.from(
      container!.querySelectorAll<HTMLButtonElement>('.documentBlockTypeMenu button')
    ).find((button) => button.textContent?.includes('Paragraph'))!
    await click(paragraph)
    expect(onBlockCommand).toHaveBeenCalledWith('setParagraph')
  })

  test('shows every supported block type and highlights the provider-confirmed list kind', async () => {
    const onBlockCommand = vi.fn()
    await renderToolbar({
      context: createContext('numberedList'),
      onBlockCommand
    })

    await click(container!.querySelector<HTMLButtonElement>('.documentBlockTypeButton')!)
    const buttons = Array.from(
      container!.querySelectorAll<HTMLButtonElement>('.documentBlockTypeMenu button')
    )
    expect(buttons).toHaveLength(10)
    expect(buttons.map((button) => button.getAttribute('data-block-command'))).toEqual([
      'setParagraph',
      'setHeading1',
      'setHeading2',
      'setHeading3',
      'setHeading4',
      'setHeading5',
      'setHeading6',
      'setBulletList',
      'setNumberedList',
      'setTermList'
    ])
    expect(
      buttons.find((button) => button.dataset.blockCommand === 'setNumberedList')
        ?.getAttribute('aria-checked')
    ).toBe('true')

    await click(buttons.find((button) => button.dataset.blockCommand === 'setBulletList')!)
    expect(onBlockCommand).toHaveBeenCalledWith('setBulletList')
  })
})

async function renderToolbar(overrides: Partial<Parameters<typeof createToolbar>[0]> = {}): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(createToolbar(overrides)))
}

function createToolbar({
  onFormat = vi.fn(),
  onOpenSourceLens = vi.fn(),
  onOpenTableEditor = vi.fn(),
  onOpenMermaidEditor = vi.fn(),
  onBlockCommand = vi.fn(),
  context = null,
  selectedVisualStructure = null,
  parentPointerDown = vi.fn()
}: {
  onFormat?: (command: SelectionFormatCommand) => void
  onBlockCommand?: (command: SourceCommandKind) => void
  context?: Parameters<typeof DocumentSelectionToolbar>[0]['context']
  onOpenSourceLens?: () => void
  onOpenTableEditor?: () => void
  onOpenMermaidEditor?: () => void
  selectedVisualStructure?: Parameters<typeof DocumentSelectionToolbar>[0]['selectedVisualStructure']
  parentPointerDown?: () => void
} = {}) {
  return (
    <div onPointerDown={parentPointerDown}>
      <DocumentSelectionToolbar
        anchorBox={{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }}
        selectionBoxes={[{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }]}
        pageSize={{ width: 100, height: 100 }}
        selectedVisualStructure={selectedVisualStructure}
        context={context}
        onFormat={onFormat}
        onBlockCommand={onBlockCommand}
        onOpenSourceLens={onOpenSourceLens}
        onOpenTableEditor={onOpenTableEditor}
        onOpenMermaidEditor={onOpenMermaidEditor}
      />
    </div>
  )
}

function createContext(
  kind: 'paragraph' | 'heading' | 'bulletList' | 'numberedList' | 'termList',
  styles: Array<'strong' | 'emphasis' | 'raw'> = [],
  headingLevel?: number
): Parameters<typeof DocumentSelectionToolbar>[0]['context'] {
  return {
    kind,
    headingLevel,
    styles,
    range: {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', line: 0, column: 0, offset: 0 },
      end: { path: '/workspace/main.typ', line: 0, column: 8, offset: 8 }
    }
  }
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
  })
}
