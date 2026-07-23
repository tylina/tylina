// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { TableEditorModal } from '../../../src/renderer/src/table-editor/ui'
import type { SourceToolState } from '../../../src/renderer/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => { for (const unmount of mountedRoots.splice(0)) unmount() })
  document.body.replaceChildren()
})

describe('Table editor UI', () => {
  test('exposes presets, editable cells, structure controls, source, and true preview', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onCellChange = vi.fn()
    const onPresetChange = vi.fn()
    const onCaptionChange = vi.fn()
    const onAddRow = vi.fn()
    const onRemoveRow = vi.fn()
    const onAddColumn = vi.fn()
    const onRemoveColumn = vi.fn()
    const onPasteCells = vi.fn()
    const onMergeCells = vi.fn()
    const onSplitCell = vi.fn()
    const onUndo = vi.fn()
    const onRedo = vi.fn()
    const onInsert = vi.fn()
    act(() => root.render(<TableEditorModal
      isOpen
      model={{
        columns: 2, rows: [['Name', 'Value'], ['A', '1']], headerRows: 1,
        preset: 'threeLine', figure: true, caption: 'Results'
      }}
      inspectionState={{
        stage: 'ready',
        inspection: {
          model: {
            columns: 2, rows: [['Name', 'Value'], ['A', '1']], headerRows: 1,
            preset: 'threeLine', figure: true, caption: 'Results'
          },
          existing: true,
          editable: true,
          captionEditable: true
        }
      }}
      state={readyState()}
      previewOnBlankDocument={false}
      canUndo
      canRedo
      onCellChange={onCellChange}
      onAddRow={onAddRow}
      onRemoveRow={onRemoveRow}
      onAddColumn={onAddColumn}
      onRemoveColumn={onRemoveColumn}
      onHeaderChange={vi.fn()}
      onPresetChange={onPresetChange}
      onFigureChange={vi.fn()}
      onCaptionChange={onCaptionChange}
      onPasteCells={onPasteCells}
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
    expect(onPasteCells).toHaveBeenCalledWith(1, 1, '10\tReady\n20\tDone')

    const headerCell = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Row 1, column 1"]'
    )!
    act(() => headerCell.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 4 }
    )))
    act(() => selectedCell.dispatchEvent(new PointerEvent(
      'pointerover',
      { bubbles: true, buttons: 1, pointerId: 4 }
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

    act(() => first.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 7 }
    )))
    act(() => last.dispatchEvent(new PointerEvent(
      'pointerover',
      { bubbles: true, buttons: 1, pointerId: 7 }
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
    expect(merged.style.gridColumn).toBe('1 / span 2')
    act(() => merged.dispatchEvent(new PointerEvent(
      'pointerdown',
      { bubbles: true, button: 0, buttons: 1, pointerId: 8 }
    )))
    const split = container.querySelector<HTMLButtonElement>('[title="Split merged cell"]')!
    expect(split.disabled).toBe(false)
    act(() => split.click())
    expect(onSplitCell).toHaveBeenCalledWith(0, 0)
  })
})

function readyState(): SourceToolState {
  return {
    stage: 'ready',
    issue: null,
    draft: {
      filePath: '/workspace/main.typ', startOffset: 0, endOffset: 0, before: '',
      replacement: '#table(columns: 2, [A], [B])'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
