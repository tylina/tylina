// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MathEditorModal } from '../../../src/renderer/src/math-editor/ui'
import type { SourceToolState } from '../../../src/renderer/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) unmount()
  })
  document.body.replaceChildren()
})

describe('Math editor UI', () => {
  test('keeps MathLive and LaTeX source synchronized and exposes a true preview', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const field = document.createElement('math-field') as HTMLElement & { value: string }
    field.value = ''
    const onLatexChange = vi.fn()
    const onPlacementChange = vi.fn()
    const onInsert = vi.fn()
    const props = {
      isOpen: true,
      state: readyState(),
      latex: 'x^2',
      placement: 'inline' as const,
      mathConversionMode: 'mitex' as const,
      onLatexChange,
      onPlacementChange,
      onClose: vi.fn(),
      onInsert,
      createMathfield: vi.fn(async () => field)
    }

    await act(async () => root.render(<MathEditorModal {...props} />))
    expect(field.value).toBe('x^2')
    expect(container.textContent).toContain('MiTeX')
    expect(container.querySelector('.mathEditorPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.mathEditorPreviewSection pre')?.textContent)
      .toBe('#mi(`x^2`)')

    field.value = '\\sqrt{x}'
    act(() => field.dispatchEvent(new Event('input')))
    expect(onLatexChange).toHaveBeenCalledWith('\\sqrt{x}')

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
      textarea,
      '\\frac{a}{b}'
    )
    act(() => textarea.dispatchEvent(new Event('input', { bubbles: true })))
    expect(onLatexChange).toHaveBeenCalledWith('\\frac{a}{b}')

    const displayButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.mathEditorPlacement button')
    )[1]
    act(() => displayButton.click())
    expect(onPlacementChange).toHaveBeenCalledWith('display')

    const insertButton = container.querySelector<HTMLButtonElement>('.mathEditorFooter .isPrimary')!
    expect(insertButton.disabled).toBe(false)
    act(() => insertButton.click())
    expect(onInsert).toHaveBeenCalledTimes(1)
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
      replacement: '#mi(`x^2`)'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
