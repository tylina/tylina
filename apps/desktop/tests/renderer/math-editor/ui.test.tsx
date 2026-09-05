// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { MathEditorModal } from '../../../../../packages/editor/src/math-editor/ui'
import type { SourceToolState } from '../../../../../packages/editor/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) unmount()
  })
  document.body.replaceChildren()
  Reflect.deleteProperty(window, 'mathVirtualKeyboard')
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
    const onMathConversionModeChange = vi.fn()
    const onPreviewOnBlankDocumentChange = vi.fn()
    const onInsert = vi.fn()
    const hideVirtualKeyboard = vi.fn()
    Object.defineProperty(window, 'mathVirtualKeyboard', {
      configurable: true,
      value: { hide: hideVirtualKeyboard }
    })
    const props = {
      isOpen: true,
      state: readyState(),
      latex: 'x^2',
      placement: 'inline' as const,
      mathConversionMode: 'mitex' as const,
      previewOnBlankDocument: false,
      onLatexChange,
      onPlacementChange,
      onMathConversionModeChange,
      onPreviewOnBlankDocumentChange,
      onClose: vi.fn(),
      onInsert,
      createMathfield: vi.fn(async () => field)
    }

    await act(async () => root.render(<MathEditorModal {...props} />))
    expect(field.value).toBe('x^2')
    expect(container.textContent).toContain('MiTeX')
    expect(container.querySelector('.mathEditorPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.mathEditorGeneratedSource')).toBeNull()
    const [, sourceTab] = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    act(() => sourceTab.click())
    expect(container.querySelector('.mathEditorPreviewPages')).toBeNull()
    expect(container.querySelector('.mathEditorGeneratedSource')?.textContent)
      .toBe('#mi(`x^2`)')

    const formulaConversion = container.querySelector<HTMLSelectElement>(
      '.editorToolFormulaConversion select'
    )!
    expect(formulaConversion.getAttribute('aria-label')).toBe('Formula Conversion')
    expect(Array.from(formulaConversion.options).map((option) => option.textContent))
      .toEqual(['Tylax', 'MiTeX'])
    expect(container.querySelector('.editorToolFormulaConversion span')).toBeNull()
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
      formulaConversion,
      'native-typst'
    )
    act(() => formulaConversion.dispatchEvent(new Event('change', { bubbles: true })))
    expect(onMathConversionModeChange).toHaveBeenCalledWith('native-typst')

    act(() => container.querySelector<HTMLInputElement>(
      '.editorToolBlankDocumentOption input'
    )!.click())
    expect(onPreviewOnBlankDocumentChange).toHaveBeenCalledWith(true)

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

    await act(async () => root.render(
      <MathEditorModal
        {...props}
        state={{ ...readyState(), stage: 'compiling' }}
      />
    ))
    expect(
      container.querySelector<HTMLButtonElement>('.mathEditorFooter .isPrimary')!.disabled
    ).toBe(false)

    await act(async () => root.render(<MathEditorModal {...props} isOpen={false} />))
    expect(hideVirtualKeyboard).toHaveBeenCalledWith({ animate: false })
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
      selectionOffset: 0,
      replacement: '#mi(`x^2`)'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
