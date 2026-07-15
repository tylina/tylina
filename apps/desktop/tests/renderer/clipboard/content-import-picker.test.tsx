// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContentImportPicker } from '../../../src/renderer/src/clipboard/content-import-picker'

describe('content import picker', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
  })

  test('shows all formats, marks the active parser, and disables unavailable TeX', () => {
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onSelect = vi.fn()
    act(() => {
      root.render(
        <ContentImportPicker
          session={{
            filePath: '/untitled/main.typ',
            start: 0,
            end: 8,
            activeFormat: 'markdown',
            detectedFormat: 'markdown',
            candidates: {
              plain: 'Heading',
              markdown: '= Heading',
              typst: '# Heading',
              html: '= Heading',
              tex: null
            },
            origins: { plain: 'text/plain', html: 'text/html' }
          }}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={onSelect}
        />
      )
    })

    const buttons = Array.from(container.querySelectorAll('button'))
    expect(buttons.map((button) => button.querySelector('strong')?.textContent)).toEqual([
      'Plain text', 'Markdown', 'Typst', 'HTML', 'TeX'
    ])
    expect(buttons[0].querySelector('small')?.textContent).toBe('text/plain')
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[4].disabled).toBe(true)
    expect(container.querySelector('pre')?.textContent).toBe('= Heading')

    act(() => buttons[2].click())
    expect(onSelect).toHaveBeenCalledWith('typst')
    act(() => root.unmount())
  })
})
