// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  DocumentContextKind,
  SourceCommandKind
} from '@tylina/document-intelligence'

import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import {
  DocumentSelectionToolbar,
  type SelectionFormatCommand
} from '../../../../../packages/editor/src/document/selection-toolbar'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.restoreAllMocks()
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

  test('routes provider-backed selection expansion and enables shrinking after expansion', async () => {
    const onExpandSelection = vi.fn()
    const onShrinkSelection = vi.fn()
    const parentPointerDown = vi.fn()
    await renderToolbar({
      canShrinkSelection: false,
      onExpandSelection,
      onShrinkSelection,
      parentPointerDown
    })

    const shrink = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="shrinkSelection"]'
    )!
    const expand = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="expandSelection"]'
    )!
    expect(shrink.disabled).toBe(true)
    expect(shrink.title).toMatch(/←/u)
    expect(expand.title).toMatch(/→/u)
    await click(expand)
    expect(onExpandSelection).toHaveBeenCalledTimes(1)

    await act(async () => {
      root?.render(createToolbar({
        canShrinkSelection: true,
        onExpandSelection,
        onShrinkSelection,
        parentPointerDown
      }))
    })
    const enabledShrink = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="shrinkSelection"]'
    )!
    await click(enabledShrink)
    expect(onShrinkSelection).toHaveBeenCalledTimes(1)
    expect(parentPointerDown).not.toHaveBeenCalled()
  })

  test('opens Agent from the selection without releasing pointer ownership', async () => {
    const onAskAgent = vi.fn()
    const parentPointerDown = vi.fn()
    await renderToolbar({ onAskAgent, parentPointerDown })

    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="askAgent"]'
    )!)

    expect(onAskAgent).toHaveBeenCalledOnce()
    expect(parentPointerDown).not.toHaveBeenCalled()
    const actions = [...container!.querySelectorAll<HTMLElement>(
      '[data-selection-action]'
    )].map((element) => element.dataset.selectionAction)
    expect(actions.indexOf('askAgent')).toBeLessThan(
      actions.indexOf('editSource')
    )
  })

  test('offers provider-backed selection Skills without sending a task', async () => {
    const onAskAgent = vi.fn()
    const parentPointerDown = vi.fn()
    await renderToolbar({ onAskAgent, parentPointerDown })

    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="agentSkills"]'
    )!)
    expect(Array.from(container!.querySelectorAll<HTMLElement>(
      '[data-selection-agent-skill]'
    )).map((item) => item.dataset.selectionAgentSkill)).toEqual([
      'improve-writing',
      'summarize-content',
      'organize-notes'
    ])
    expect(onAskAgent).not.toHaveBeenCalled()

    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-agent-skill="improve-writing"]'
    )!)
    expect(onAskAgent).toHaveBeenCalledWith('improve-writing')
    expect(container!.querySelector('.documentSelectionAgentMenu')).toBeNull()
    expect(parentPointerDown).not.toHaveBeenCalled()
  })

  test('keeps the selection Skill menu inside the clipped slide viewport', async () => {
    await renderToolbar({ onAskAgent: vi.fn() })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement): DOMRect {
        if (this.classList.contains('documentSurface')) {
          return createClientRect(120, 0, 800, 760)
        }
        if (this.classList.contains('typstPreviewStack')) {
          return createClientRect(150, 18, 640, 662)
        }
        if (this.classList.contains('documentSelectionAgentControl')) {
          return createClientRect(176, 420, 36, 24)
        }
        if (this.classList.contains('documentSelectionAgentMenu')) {
          return createClientRect(0, 0, 264, 200)
        }
        return createClientRect(0, 0, 0, 0)
      })

    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="agentSkills"]'
    )!)

    const menu = container!.querySelector<HTMLElement>(
      '.documentSelectionAgentMenu'
    )!
    expect(menu.dataset.placement).toBe('below')
    expect(menu.style.left).toBe('-18px')
    expect(menu.style.top).toBe('31px')
    expect(menu.style.width).toBe('264px')
    expect(menu.style.maxHeight).toBe('221px')
  })

  test('ranks semantic selection Skills from provider context', async () => {
    const onAskAgent = vi.fn()
    await renderToolbar({
      context: createContext('math'),
      onAskAgent
    })
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="agentSkills"]'
    )!)
    expect(container!.querySelector(
      '[data-selection-agent-skill]'
    )?.getAttribute('data-selection-agent-skill')).toBe('review-math-proof')
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="agentSkills"]'
    )!)

    await act(async () => {
      root?.render(createToolbar({
        onAskAgent,
        selectedVisualStructure: { kind: 'table', wholeSelection: true }
      }))
    })
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="agentSkills"]'
    )!)
    expect(container!.querySelector(
      '[data-selection-agent-skill]'
    )?.getAttribute('data-selection-agent-skill')).toBe('clarify-table')
  })

  test('keeps a compact color panel open for pointer input and applies swatches', async () => {
    const onTextColor = vi.fn()
    await renderToolbar({ onTextColor })
    const colorButton = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="setTextColor"]'
    )!
    await click(colorButton)

    const popover = container!.querySelector<HTMLElement>('.documentTextColorPopover')!
    const swatch = popover.querySelector<HTMLButtonElement>('[aria-label="#cf222e"]')!
    swatch.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
    expect(container!.querySelector('.documentTextColorPopover')).not.toBeNull()
    await click(swatch)

    expect(onTextColor).toHaveBeenCalledWith('#cf222e')
    expect(container!.querySelector('.documentTextColorPopover')).toBeNull()
  })

  test('opens an in-app palette without replacing the compact value inputs', async () => {
    await renderToolbar()
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="setTextColor"]'
    )!)

    const paletteButton = container!.querySelector<HTMLButtonElement>(
      '[aria-label="Color palette"]'
    )!
    expect(container!.querySelector('.documentTextColorPalette')).toBeNull()
    await click(paletteButton)
    expect(container!.querySelector('.documentTextColorPalette')).not.toBeNull()
    expect(container!.querySelector('.documentTextColorHexInput')).not.toBeNull()
    expect(container!.querySelectorAll('.documentTextColorRgbRow input')).toHaveLength(3)
  })

  test('accepts hexadecimal colors with an optional prefix and any letter case', async () => {
    const onTextColor = vi.fn()
    await renderToolbar({ onTextColor })
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="setTextColor"]'
    )!)
    const hex = container!.querySelector<HTMLInputElement>('.documentTextColorHexInput')!

    await act(async () => {
      setInputValue(hex, 'D73a49')
      hex.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    })

    expect(onTextColor).toHaveBeenCalledWith('#d73a49')
  })

  test('synchronizes compact RGB fields and applies values from zero to 255', async () => {
    const onTextColor = vi.fn()
    await renderToolbar({ onTextColor })
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="setTextColor"]'
    )!)
    const red = container!.querySelector<HTMLInputElement>('[aria-label="Red"]')!
    const green = container!.querySelector<HTMLInputElement>('[aria-label="Green"]')!
    const blue = container!.querySelector<HTMLInputElement>('[aria-label="Blue"]')!

    await act(async () => {
      setInputValue(red, '255')
      setInputValue(green, '128')
      setInputValue(blue, '0')
    })
    expect(container!.querySelector<HTMLInputElement>('.documentTextColorHexInput')!.value)
      .toBe('#ff8000')
    await act(async () => {
      blue.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    })
    expect(onTextColor).toHaveBeenCalledWith('#ff8000')
  })

  test('keeps invalid hexadecimal and RGB values open for correction', async () => {
    const onTextColor = vi.fn()
    await renderToolbar({ onTextColor })
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="setTextColor"]'
    )!)
    const red = container!.querySelector<HTMLInputElement>('[aria-label="Red"]')!
    await act(async () => {
      setInputValue(red, '256')
      red.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    })

    expect(onTextColor).not.toHaveBeenCalled()
    expect(red.getAttribute('aria-invalid')).toBe('true')
    expect(container!.querySelector('.documentTextColorPopover')).not.toBeNull()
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

  test.each(['raw', 'math', 'mixed'] as const)(
    'keeps %s selections focused on semantic navigation and source editing',
    async (kind) => {
      await renderToolbar({ context: createContext(kind) })

      expect(container!.querySelector('.documentBlockTypeButton')).toBeNull()
      expect(container!.querySelector('[data-selection-action="toggleStrong"]')).toBeNull()
      expect(container!.querySelector('[data-selection-action="setTextColor"]')).toBeNull()
      expect(container!.querySelector('[data-selection-action="expandSelection"]')).not.toBeNull()
      expect(container!.querySelector('[data-selection-action="editSource"]')).not.toBeNull()
    }
  )

  test('does not flash mutating actions while provider selection context is pending', async () => {
    await renderToolbar({ context: null })

    expect(container!.querySelector('.documentBlockTypeButton')).toBeNull()
    expect(container!.querySelector('[data-selection-action="toggleStrong"]')).toBeNull()
    expect(container!.querySelector('[data-selection-action="setTextColor"]')).toBeNull()
    expect(container!.querySelector('[data-selection-action="editSource"]')).not.toBeNull()
  })

  test('keeps canonical copy and cut actions in a compact overflow menu', async () => {
    const onCopy = vi.fn()
    const onCut = vi.fn()
    const parentPointerDown = vi.fn()
    await renderToolbar({ onCopy, onCut, parentPointerDown })

    const more = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="more"]'
    )!
    await click(more)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="copy"]'
    )!)
    expect(onCopy).toHaveBeenCalledOnce()
    expect(container!.querySelector('.documentSelectionOverflowMenu')).toBeNull()

    await click(more)
    expect(container!.querySelector(
      '[data-selection-overflow-action="insert-below"]'
    )).toBeNull()
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="cut"]'
    )!)
    expect(onCut).toHaveBeenCalledOnce()
    expect(parentPointerDown).not.toHaveBeenCalled()
  })

  test('reveals every source-backed selection in Nodes from the overflow menu', async () => {
    const onShowInNodes = vi.fn()
    await renderToolbar({ onShowInNodes })

    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="more"]'
    )!)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="show-in-nodes"]'
    )!)

    expect(onShowInNodes).toHaveBeenCalledOnce()
    expect(container!.querySelector('.documentSelectionOverflowMenu')).toBeNull()
  })

  test('moves keyboard focus through selection overflow and restores its trigger', async () => {
    await renderToolbar()
    const more = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="more"]'
    )!
    more.focus()

    await keyDown(more, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-selection-overflow-action')).toBe('copy')

    await keyDown(document.activeElement as HTMLElement, 'ArrowDown')
    expect(document.activeElement?.getAttribute('data-selection-overflow-action')).toBe('cut')
    await keyDown(document.activeElement as HTMLElement, 'End')
    expect(document.activeElement?.getAttribute('data-selection-overflow-action'))
      .toBe('show-in-nodes')

    await keyDown(document.activeElement as HTMLElement, 'Escape')
    expect(container!.querySelector('.documentSelectionOverflowMenu')).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  test('adds provider-confirmed list hierarchy actions to selection overflow', async () => {
    const onBlockCommand = vi.fn()
    await renderToolbar({
      context: createContext('numberedList'),
      onBlockCommand
    })

    const more = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="more"]'
    )!
    await click(more)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="outdent"]'
    )!)
    expect(onBlockCommand).toHaveBeenCalledWith('outdentList')

    await click(more)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="indent"]'
    )!)
    expect(onBlockCommand).toHaveBeenCalledWith('indentList')
  })

  test('adds structure actions only when the exact block target is available', async () => {
    const onDuplicateBelow = vi.fn()
    const onInsertBelow = vi.fn()
    const onDeleteBlock = vi.fn()
    await renderToolbar({ onDuplicateBelow, onInsertBelow, onDeleteBlock })

    const more = container!.querySelector<HTMLButtonElement>(
      '[data-selection-action="more"]'
    )!
    await click(more)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="duplicate-below"]'
    )!)
    expect(onDuplicateBelow).toHaveBeenCalledOnce()

    await click(more)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="insert-below"]'
    )!)
    expect(onInsertBelow).toHaveBeenCalledOnce()

    await click(more)
    await click(container!.querySelector<HTMLButtonElement>(
      '[data-selection-overflow-action="delete-block"]'
    )!)
    expect(onDeleteBlock).toHaveBeenCalledOnce()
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
  onTextColor = vi.fn(),
  onOpenSourceLens = vi.fn(),
  onOpenTableEditor = vi.fn(),
  onOpenMermaidEditor = vi.fn(),
  onAskAgent,
  onCopy = vi.fn(),
  onCut = vi.fn(),
  onShowInNodes = vi.fn(),
  onDuplicateBelow,
  onInsertBelow,
  onDeleteBlock,
  onBlockCommand = vi.fn(),
  canShrinkSelection = false,
  onExpandSelection = vi.fn(),
  onShrinkSelection = vi.fn(),
  context = createContext('paragraph'),
  selectedVisualStructure = null,
  parentPointerDown = vi.fn()
}: {
  onFormat?: (command: SelectionFormatCommand) => void
  onTextColor?: (color: string) => void
  onBlockCommand?: (command: SourceCommandKind) => void
  canShrinkSelection?: boolean
  onExpandSelection?: () => void
  onShrinkSelection?: () => void
  context?: Parameters<typeof DocumentSelectionToolbar>[0]['context']
  onOpenSourceLens?: () => void
  onOpenTableEditor?: () => void
  onOpenMermaidEditor?: () => void
  onAskAgent?: (skillId?: WorkspaceAgentSkillId) => void
  onCopy?: () => void
  onCut?: () => void
  onShowInNodes?: () => void
  onDuplicateBelow?: () => void
  onInsertBelow?: () => void
  onDeleteBlock?: () => void
  selectedVisualStructure?: Parameters<typeof DocumentSelectionToolbar>[0]['selectedVisualStructure']
  parentPointerDown?: () => void
} = {}) {
  return (
    <div className="documentSurface" onPointerDown={parentPointerDown}>
      <div className="typstPreviewStack">
        <DocumentSelectionToolbar
          selectionKey="0:20:30:40:12"
          selectedVisualStructure={selectedVisualStructure}
          context={context}
          onFormat={onFormat}
          onTextColor={onTextColor}
          onBlockCommand={onBlockCommand}
          canShrinkSelection={canShrinkSelection}
          onExpandSelection={onExpandSelection}
          onShrinkSelection={onShrinkSelection}
          onOpenSourceLens={onOpenSourceLens}
          onOpenTableEditor={onOpenTableEditor}
          onOpenMermaidEditor={onOpenMermaidEditor}
          onAskAgent={onAskAgent}
          onCopy={onCopy}
          onCut={onCut}
          onShowInNodes={onShowInNodes}
          onDuplicateBelow={onDuplicateBelow}
          onInsertBelow={onInsertBelow}
          onDeleteBlock={onDeleteBlock}
        />
      </div>
    </div>
  )
}

function createContext(
  kind: DocumentContextKind,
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

async function keyDown(element: HTMLElement, key: string): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }))
  })
}

function createClientRect(
  left: number,
  top: number,
  width: number,
  height: number
): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({})
  }
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
