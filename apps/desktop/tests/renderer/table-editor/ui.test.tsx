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
    act(() => container.querySelector<HTMLButtonElement>('.tableEditorFooter .isPrimary')!.click())
    expect(onInsert).toHaveBeenCalledOnce()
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
