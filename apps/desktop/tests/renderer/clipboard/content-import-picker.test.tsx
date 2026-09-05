// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContentImportPicker } from '../../../../../packages/editor/src/clipboard/content-import-picker'

const session = {
  filePath: '/untitled/main.typ',
  start: 0,
  end: 8,
  activeFormat: 'markdown' as const,
  detectedFormat: 'markdown' as const,
  candidates: {
    plain: 'Heading',
    markdown: '= Heading',
    typst: '# Heading',
    html: '= Heading',
    tex: null
  },
  origins: { plain: 'text/plain', html: 'text/html' }
}

describe('content import picker', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
  })

  test('shows only five compact format icons and uses the Typst mark', () => {
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onSelect = vi.fn()
    const onDismiss = vi.fn()
    act(() => {
      root.render(
        <ContentImportPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={onSelect}
          onDismiss={onDismiss}
        />
      )
    })

    const buttons = Array.from(container.querySelectorAll('button'))
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Use Plain text', 'Use Markdown', 'Use Typst', 'Use HTML', 'Conversion unavailable'
    ])
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[4].disabled).toBe(true)
    expect(buttons[2].querySelector('[data-content-format-icon="typst"]')).not.toBeNull()
    expect(container.querySelector('.contentImportPickerHeader')).toBeNull()
    expect(container.querySelector('.contentImportSourcePreview')).toBeNull()

    act(() => buttons[2].click())
    expect(onSelect).toHaveBeenCalledWith('typst')
    act(() => root.unmount())
  })

  test('dismisses on outside pointer or keyboard activity but not inside interaction', () => {
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onDismiss = vi.fn()
    act(() => {
      root.render(
        <ContentImportPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={vi.fn()}
          onDismiss={onDismiss}
        />
      )
    })

    const button = container.querySelector('button') as HTMLButtonElement
    act(() => button.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(onDismiss).not.toHaveBeenCalled()

    act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(onDismiss).toHaveBeenCalledOnce()
    onDismiss.mockClear()

    act(() => document.body.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'ArrowRight'
    })))
    expect(onDismiss).toHaveBeenCalledOnce()
    act(() => root.unmount())
  })

  test('stays inside the page and moves above a selection near the lower-right edge', () => {
    container = document.createElement('div')
    document.body.append(container)
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const box = this.classList.contains('contentImportPicker')
          ? { left: 0, top: 0, width: 122, height: 28 }
          : { left: 0, top: 0, width: 200, height: 100 }
        return {
          ...box,
          right: box.left + box.width,
          bottom: box.top + box.height,
          x: box.left,
          y: box.top,
          toJSON: () => box
        } as DOMRect
      })
    const root = createRoot(container)
    act(() => {
      root.render(
        <ContentImportPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 95, y: 98, width: 5, height: 10 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={vi.fn()}
          onDismiss={vi.fn()}
        />
      )
    })

    const picker = container.querySelector('[data-testid="content-import-picker"]') as HTMLElement
    expect(picker.dataset.documentPickerVertical).toBe('above')
    expect(picker.style.left).toBe('70px')
    expect(picker.style.top).toBe('52px')

    act(() => root.unmount())
    rect.mockRestore()
  })
})
