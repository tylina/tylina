// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ChecklistEditorModal } from '../../../src/renderer/src/checklist-editor/ui'
import type { SourceToolState } from '../../../src/renderer/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let cleanup: (() => void) | null = null

afterEach(() => {
  act(() => cleanup?.())
  cleanup = null
  document.body.replaceChildren()
})

describe('Checklist editor UI', () => {
  test('edits statuses and tasks while exposing source, preview, and row actions', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanup = () => root.unmount()
    const onItemChange = vi.fn()
    const onAddItem = vi.fn()
    const onMoveItem = vi.fn()
    const onInsert = vi.fn()

    act(() => root.render(<ChecklistEditorModal
      isOpen
      model={{
        items: [
          { status: 'unchecked', text: 'Plan' },
          { status: 'checked', text: 'Done' }
        ],
        light: false
      }}
      state={readyState()}
      onItemChange={onItemChange}
      onAddItem={onAddItem}
      onRemoveItem={vi.fn()}
      onMoveItem={onMoveItem}
      onLightChange={vi.fn()}
      onClose={vi.fn()}
      onInsert={onInsert}
    />))

    expect(container.querySelectorAll('.checklistEditorItem')).toHaveLength(2)
    expect(container.querySelector('.checklistEditorPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.checklistEditorGeneratedSource pre')?.textContent)
      .toContain('@preview/cheq:0.3.0')
    act(() => container.querySelector<HTMLButtonElement>('.checklistEditorAdd')!.click())
    expect(onAddItem).toHaveBeenCalledOnce()
    const moveDown = container.querySelectorAll<HTMLButtonElement>('.checklistEditorItemActions button')[1]
    act(() => moveDown.click())
    expect(onMoveItem).toHaveBeenCalledWith(0, 1)
    const task = container.querySelectorAll<HTMLInputElement>('.checklistEditorItem > input')[0]
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        task,
        'Changed'
      )
      task.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onItemChange).toHaveBeenCalledWith(0, { text: 'Changed' })
    act(() => container.querySelector<HTMLButtonElement>('.checklistEditorFooter .isPrimary')!.click())
    expect(onInsert).toHaveBeenCalledOnce()
  })
})

function readyState(): SourceToolState {
  return {
    stage: 'ready',
    issue: null,
    draft: {
      filePath: '/workspace/main.typ',
      startOffset: 0,
      endOffset: 0,
      before: '',
      replacement: '#{\n  import "@preview/cheq:0.3.0": checklist\n}'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
