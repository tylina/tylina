// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { TableEditorModal } from '../../../../../packages/editor/src/table-editor/ui'
import type { SourceToolState } from '../../../../../packages/editor/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => { for (const unmount of mountedRoots.splice(0)) unmount() })
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('Table editor UI', () => {
  test('exposes presets, editable cells, structure controls, source, and true preview', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onCellChange = vi.fn()
    const onCellModeChange = vi.fn()
    const onPresetChange = vi.fn()
    const onCaptionChange = vi.fn()
    const onAddRow = vi.fn()
    const onRemoveRow = vi.fn()
    const onAddColumn = vi.fn()
    const onRemoveColumn = vi.fn()
    const onPasteCells = vi.fn()
    const onClearCells = vi.fn()
    const onMergeCells = vi.fn()
    const onSplitCell = vi.fn()
    const onUndo = vi.fn()
    const onRedo = vi.fn()
    const onInsert = vi.fn()
    act(() => root.render(<TableEditorModal
      isOpen
      model={{
        columns: 2, rows: [['Name', 'Value'], ['A', '1']], headerRows: 1,
        cellModes: [['markup', 'markup'], ['markup', 'script']],
        preset: 'threeLine', figure: true, caption: 'Results'
      }}
      inspectionState={{
        stage: 'ready',
        inspection: {
          model: {
            columns: 2, rows: [['Name', 'Value'], ['A', '1']], headerRows: 1,
            cellModes: [['markup', 'markup'], ['markup', 'script']],
            preset: 'threeLine', figure: true, caption: 'Results'
          },
          existing: true,
          editable: true,
          structureEditable: true,
          captionEditable: true
        }
      }}
      state={readyState()}
      previewOnBlankDocument={false}
      canUndo
      canRedo
      onCellChange={onCellChange}
      onCellModeChange={onCellModeChange}
      onAddRow={onAddRow}
      onRemoveRow={onRemoveRow}
      onAddColumn={onAddColumn}
      onRemoveColumn={onRemoveColumn}
      onHeaderChange={vi.fn()}
      onPresetChange={onPresetChange}
      onFigureChange={vi.fn()}
      onCaptionChange={onCaptionChange}
      onPasteCells={onPasteCells}
      onClearCells={onClearCells}
      onFillCells={vi.fn()}
      onMergeCells={onMergeCells}
      onSplitCell={onSplitCell}
      onUndo={onUndo}
      onRedo={onRedo}
      onCompositionChange={vi.fn()}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={onInsert}
    />))

    expect(container.querySelectorAll('.tableEditorGrid textarea')).toHaveLength(4)
    const figureToggle = container.querySelector<HTMLInputElement>(
      '.tableEditorFigureOptions input[type="checkbox"]'
    )!
    expect(figureToggle.checked).toBe(true)
    expect(figureToggle.disabled).toBe(true)
    const caption = container.querySelector<HTMLTextAreaElement>(
      '.tableEditorCaptionField textarea'
    )!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      ?.call(caption, 'Updated results')
    act(() => caption.dispatchEvent(new Event('input', { bubbles: true })))
    expect(onCaptionChange).toHaveBeenCalledWith('Updated results')
    expect(container.querySelector('.tableEditorPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.tableEditorSource')).toBeNull()
    const [, sourceTab] = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    act(() => sourceTab.click())
    expect(container.querySelector('.tableEditorPreviewPages')).toBeNull()
    expect(container.querySelector('.tableEditorSource')?.textContent).toContain('#table')
    const striped = Array.from(container.querySelectorAll<HTMLButtonElement>('.tableEditorPresetList button'))[3]
    act(() => striped.click())
    expect(onPresetChange).toHaveBeenCalledWith('striped')
    const cell = container.querySelector<HTMLTextAreaElement>('.tableEditorGrid textarea')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(cell, 'Changed')
    act(() => cell.dispatchEvent(new Event('input', { bubbles: true })))
    expect(onCellChange).toHaveBeenCalledWith(0, 0, 'Changed')

    const selectedCell = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Row 2, column 2"]'
    )!
    act(() => selectedCell.focus())
    const mode = container.querySelector<HTMLSelectElement>('.tableEditorCellMode')!
    expect(mode.value).toBe('script')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      ?.call(mode, 'math')
    act(() => mode.dispatchEvent(new Event('change', { bubbles: true })))
    expect(onCellModeChange).toHaveBeenCalledWith(1, 1, 'math')
    act(() => container.querySelector<HTMLButtonElement>(
      '[title="Insert row above"]'
    )!.click())
    act(() => container.querySelector<HTMLButtonElement>(
      '[title="Insert column left"]'
    )!.click())
    expect(onAddRow).toHaveBeenCalledWith(1)
    expect(onAddColumn).toHaveBeenCalledWith(1)

    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => '10\tReady\n20\tDone' }
    })
    act(() => selectedCell.dispatchEvent(paste))
    expect(paste.defaultPrevented).toBe(true)
    expect(onPasteCells).toHaveBeenCalledWith(1, 1, '10\tReady\n20\tDone', {
      startRow: 1,
      endRow: 1,
      startColumn: 1,
      endColumn: 1
    })

    const headerCell = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Row 1, column 1"]'
    )!
    act(() => headerCell.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 4 }
    )))
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(selectedCell)
    act(() => window.dispatchEvent(new PointerEvent(
      'pointermove',
      { bubbles: true, buttons: 1, pointerId: 4, clientX: 80, clientY: 60 }
    )))
    act(() => window.dispatchEvent(new PointerEvent(
      'pointerup',
      { bubbles: true, button: 0, pointerId: 4 }
    )))
    expect(container.querySelector(
      '.tableEditorSelectionHint[data-issue="true"]'
    )).not.toBeNull()
    expect(container.querySelector<HTMLButtonElement>(
      '.tableEditorCellActions button'
    )?.disabled).toBe(true)

    act(() => container.querySelector<HTMLButtonElement>('.tableEditorFooter .isPrimary')!.click())
    expect(onInsert).toHaveBeenCalledOnce()

    const undoEvent = new KeyboardEvent('keydown', {
      key: 'z',
      metaKey: true,
      bubbles: true,
      cancelable: true
    })
    act(() => window.dispatchEvent(undoEvent))
    expect(undoEvent.defaultPrevented).toBe(true)
    expect(onUndo).toHaveBeenCalledOnce()

    const redoEvent = new KeyboardEvent('keydown', {
      key: 'z',
      metaKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true
    })
    act(() => window.dispatchEvent(redoEvent))
    expect(redoEvent.defaultPrevented).toBe(true)
    expect(onRedo).toHaveBeenCalledOnce()
  })

  test('selects a cell range and exposes source-backed merge and split actions', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onMergeCells = vi.fn()
    const onSplitCell = vi.fn()
    const props = {
      isOpen: true,
      inspectionState: {
        stage: 'ready' as const,
        inspection: {
          model: {
            columns: 2, rows: [['A', 'B'], ['C', 'D']], spans: [], headerRows: 0,
            preset: 'plain' as const, figure: false, caption: ''
          },
          existing: false,
          editable: true,
          structureEditable: true,
          captionEditable: true
        }
      },
      state: readyState(),
      previewOnBlankDocument: false,
      canUndo: true,
      canRedo: true,
      onCellChange: vi.fn(),
      onAddRow: vi.fn(),
      onRemoveRow: vi.fn(),
      onAddColumn: vi.fn(),
      onRemoveColumn: vi.fn(),
      onHeaderChange: vi.fn(),
      onPresetChange: vi.fn(),
      onFigureChange: vi.fn(),
      onCaptionChange: vi.fn(),
      onPasteCells: vi.fn(),
      onClearCells: vi.fn(),
      onFillCells: vi.fn(),
      onMergeCells,
      onSplitCell,
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onCompositionChange: vi.fn(),
      onPreviewOnBlankDocumentChange: vi.fn(),
      onClose: vi.fn(),
      onInsert: vi.fn()
    }
    act(() => root.render(<TableEditorModal
      {...props}
      model={{
        columns: 2, rows: [['A', 'B'], ['C', 'D']], spans: [], headerRows: 0,
        preset: 'plain', figure: false, caption: ''
      }}
    />))

    const first = container.querySelector<HTMLTextAreaElement>('[aria-label="Row 1, column 1"]')!
    const last = container.querySelector<HTMLTextAreaElement>('[aria-label="Row 2, column 2"]')!
    act(() => first.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 6 }
    )))
    act(() => first.focus())
    act(() => last.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 6, shiftKey: true }
    )))
    act(() => last.focus())
    act(() => window.dispatchEvent(new PointerEvent(
      'pointerup',
      { bubbles: true, button: 0, pointerId: 6, shiftKey: true }
    )))
    act(() => last.dispatchEvent(new MouseEvent(
      'click',
      { bubbles: true, button: 0, shiftKey: true }
    )))
    expect(container.querySelectorAll(
      '.tableEditorGrid textarea[data-selected="true"]'
    )).toHaveLength(4)

    const dragStart = new PointerEvent(
      'pointerdown',
      { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 7 }
    )
    act(() => first.focus())
    expect(container.querySelectorAll(
      '.tableEditorGrid textarea[data-selected="true"]'
    )).toHaveLength(1)
    act(() => first.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(first.dataset.editing).toBe('true')
    act(() => first.dispatchEvent(dragStart))
    expect(dragStart.defaultPrevented).toBe(false)
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(last)
    act(() => window.dispatchEvent(new PointerEvent(
      'pointermove',
      { bubbles: true, buttons: 1, pointerId: 7, clientX: 80, clientY: 60 }
    )))
    act(() => window.dispatchEvent(new PointerEvent(
      'pointerup',
      { bubbles: true, button: 0, pointerId: 7 }
    )))
    const merge = container.querySelector<HTMLButtonElement>('[title^="Merge selected cells"]')!
    expect(merge.disabled).toBe(false)
    act(() => merge.click())
    expect(onMergeCells).toHaveBeenCalledWith({
      startRow: 0,
      endRow: 1,
      startColumn: 0,
      endColumn: 1
    })

    act(() => root.render(<TableEditorModal
      {...props}
      model={{
        columns: 2,
        rows: [['A', ''], ['C', 'D']],
        spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }],
        headerRows: 0,
        preset: 'plain',
        figure: false,
        caption: ''
      }}
    />))
    expect(container.querySelectorAll('.tableEditorGrid textarea')).toHaveLength(3)
    const merged = container.querySelector<HTMLTextAreaElement>('[data-merged="true"]')!
    expect(merged.style.gridColumn).toBe('2 / span 2')
    act(() => merged.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 8 }
    )))
    const split = container.querySelector<HTMLButtonElement>('[title="Split merged cell"]')!
    expect(split.disabled).toBe(false)
    act(() => split.click())
    expect(onSplitCell).toHaveBeenCalledWith(0, 0)
  })

  test('supports spreadsheet headers, keyboard navigation, clipboard, and context actions', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onPasteCells = vi.fn()
    const onClearCells = vi.fn()
    const onFillCells = vi.fn()
    const model = {
      columns: 3,
      rows: [['A', 'B', 'C'], ['D', 'E', 'F'], ['G', 'H', 'I']],
      spans: [],
      headerRows: 0,
      preset: 'plain' as const,
      figure: false,
      caption: ''
    }
    act(() => root.render(<TableEditorModal
      isOpen
      model={model}
      inspectionState={{
        stage: 'ready',
        inspection: {
          model,
          existing: false,
          editable: true,
          structureEditable: true,
          captionEditable: true
        }
      }}
      state={readyState()}
      previewOnBlankDocument={false}
      canUndo={false}
      canRedo={false}
      onCellChange={vi.fn()}
      onAddRow={vi.fn()}
      onRemoveRow={vi.fn()}
      onAddColumn={vi.fn()}
      onRemoveColumn={vi.fn()}
      onHeaderChange={vi.fn()}
      onPresetChange={vi.fn()}
      onFigureChange={vi.fn()}
      onCaptionChange={vi.fn()}
      onPasteCells={onPasteCells}
      onClearCells={onClearCells}
      onFillCells={onFillCells}
      onMergeCells={vi.fn()}
      onSplitCell={vi.fn()}
      onUndo={vi.fn()}
      onRedo={vi.fn()}
      onCompositionChange={vi.fn()}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={vi.fn()}
    />))

    const columnHeaders = container.querySelectorAll<HTMLButtonElement>(
      '.tableEditorColumnHeader'
    )
    const rowHeaders = container.querySelectorAll<HTMLButtonElement>(
      '.tableEditorRowHeader'
    )
    expect(Array.from(columnHeaders, (header) => header.textContent)).toEqual(['A', 'B', 'C'])
    expect(Array.from(rowHeaders, (header) => header.textContent)).toEqual(['1', '2', '3'])

    act(() => columnHeaders[1].click())
    expect(container.querySelector('.tableEditorSelectionRange')?.textContent)
      .toBe('B1:B3')
    expect(container.querySelectorAll(
      '.tableEditorGrid textarea[data-selected="true"]'
    )).toHaveLength(3)

    act(() => rowHeaders[1].click())
    expect(container.querySelector('.tableEditorSelectionRange')?.textContent)
      .toBe('A2:C2')
    expect(container.querySelectorAll(
      '.tableEditorGrid textarea[data-selected="true"]'
    )).toHaveLength(3)

    const first = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Row 1, column 1"]'
    )!
    act(() => first.focus())
    const moveRight = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true
    })
    act(() => first.dispatchEvent(moveRight))
    expect(moveRight.defaultPrevented).toBe(true)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Row 1, column 2')

    const second = document.activeElement as HTMLTextAreaElement
    const extendDown = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      shiftKey: true,
      bubbles: true,
      cancelable: true
    })
    act(() => second.dispatchEvent(extendDown))
    expect(container.querySelector('.tableEditorSelectionRange')?.textContent)
      .toBe('B1:B2')
    expect(container.querySelector('.tableEditorSelectionCoordinate')?.textContent)
      .toBe('B2')

    const fillDown = new KeyboardEvent('keydown', {
      key: 'd',
      metaKey: true,
      bubbles: true,
      cancelable: true
    })
    act(() => (document.activeElement as HTMLTextAreaElement).dispatchEvent(fillDown))
    expect(fillDown.defaultPrevented).toBe(true)
    expect(onFillCells).toHaveBeenCalledWith({
      startRow: 0,
      endRow: 1,
      startColumn: 1,
      endColumn: 1
    }, 'down')

    const selectionEnd = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Row 2, column 2"]'
    )!
    const setData = vi.fn()
    const copy = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(copy, 'clipboardData', {
      value: { setData }
    })
    act(() => selectionEnd.dispatchEvent(copy))
    expect(copy.defaultPrevented).toBe(true)
    expect(setData).toHaveBeenCalledWith('text/plain', 'B\nE')

    const cut = new Event('cut', { bubbles: true, cancelable: true })
    Object.defineProperty(cut, 'clipboardData', {
      value: { setData: vi.fn() }
    })
    act(() => selectionEnd.dispatchEvent(cut))
    expect(onClearCells).toHaveBeenCalledWith({
      startRow: 0,
      endRow: 1,
      startColumn: 1,
      endColumn: 1
    })

    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => 'Ready' }
    })
    act(() => selectionEnd.dispatchEvent(paste))
    expect(onPasteCells).toHaveBeenCalledWith(0, 1, 'Ready', {
      startRow: 0,
      endRow: 1,
      startColumn: 1,
      endColumn: 1
    })

    const contextMenu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 80,
      clientY: 90
    })
    act(() => selectionEnd.dispatchEvent(contextMenu))
    expect(contextMenu.defaultPrevented).toBe(true)
    const menu = container.querySelector<HTMLDivElement>('.tableEditorContextMenu')!
    act(() => menu.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    })))
    expect(container.querySelector('.tableEditorContextMenu')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Row 2, column 2')

    act(() => selectionEnd.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 80,
      clientY: 90
    })))
    const clear = container.querySelector<HTMLButtonElement>(
      '[data-table-grid-action="clear"]'
    )!
    expect(clear).not.toBeNull()
    act(() => clear.click())
    expect(onClearCells).toHaveBeenCalledTimes(2)
    })
  })

  test('keeps losslessly mapped custom source styles structurally editable', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onCellChange = vi.fn()
    const onPresetChange = vi.fn()
    const customModel = {
      columns: 2,
      rows: [['Name', 'Value'], ['Alpha', '1']],
      headerRows: 0,
      preset: 'custom' as const,
      figure: false,
      caption: ''
    }
    act(() => root.render(<TableEditorModal
      isOpen
      model={customModel}
      inspectionState={{
        stage: 'ready',
        inspection: {
          model: customModel,
          existing: true,
          editable: true,
          structureEditable: true,
          captionEditable: true
        }
      }}
      state={readyState()}
      previewOnBlankDocument={false}
      canUndo={false}
      canRedo={false}
      onCellChange={onCellChange}
      onAddRow={vi.fn()}
      onRemoveRow={vi.fn()}
      onAddColumn={vi.fn()}
      onRemoveColumn={vi.fn()}
      onHeaderChange={vi.fn()}
      onPresetChange={onPresetChange}
      onFigureChange={vi.fn()}
      onCaptionChange={vi.fn()}
      onPasteCells={vi.fn()}
      onClearCells={vi.fn()}
      onFillCells={vi.fn()}
      onMergeCells={vi.fn()}
      onSplitCell={vi.fn()}
      onUndo={vi.fn()}
      onRedo={vi.fn()}
      onCompositionChange={vi.fn()}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={vi.fn()}
    />))

    const sourceStyle = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.tableEditorPresetList button')
    ).find((button) => button.textContent?.includes('Current source style'))!
    expect(sourceStyle.disabled).toBe(true)
    expect(sourceStyle.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.tableEditorSourceStyleHint')?.textContent)
      .toContain('unchanged')
    const cell = container.querySelector<HTMLTextAreaElement>('.tableEditorGrid textarea')!
    expect(cell.disabled).toBe(false)
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      ?.call(cell, 'Changed')
    act(() => cell.dispatchEvent(new Event('input', { bubbles: true })))
    expect(onCellChange).toHaveBeenCalledWith(0, 0, 'Changed')
    expect(container.querySelector<HTMLInputElement>(
      '.tableEditorGridToolbar input[type="checkbox"]'
    )?.disabled).toBe(true)
    expect(container.querySelector<HTMLButtonElement>(
      '[title="Insert row above"]'
    )?.disabled).toBe(false)
    const plain = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.tableEditorPresetList button')
    ).find((button) => button.textContent?.includes('Plain'))!
    expect(plain.disabled).toBe(false)
    act(() => plain.click())
    expect(onPresetChange).toHaveBeenCalledWith('plain')
  })

function readyState(): SourceToolState {
  return {
    stage: 'ready',
    issue: null,
    draft: {
      filePath: '/workspace/main.typ', startOffset: 0, endOffset: 0, before: '',
      selectionOffset: 0,
      replacement: '#table(columns: 2, [A], [B])'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
