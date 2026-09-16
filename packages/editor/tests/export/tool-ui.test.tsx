// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ExportToolModal } from '../../src/export/tool-ui'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

describe('ExportToolModal', () => {
  test('switches real export formats and submits configured output', async () => {
    const onChooseDestination = vi.fn(async () => ({
      kind: 'directory' as const,
      path: '/exports'
    }))
    const onExport = vi.fn(async () => ({ paths: ['/exports/page-1.png'] }))
    const onPreview = vi.fn(async () => ({
      kind: 'pages' as const,
      pages: [
        {
          pageNumber: 1,
          imageData:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mNk+M/wHwAF/gL+Xw7yGQAAAABJRU5ErkJggg=='
        }
      ]
    }))
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={onChooseDestination}
          onExport={onExport}
          onPreview={onPreview}
        />
      )
    })

    expect(text(container)).toContain('Export')
    expect(text(container)).toContain('PDF')
    expect(text(container)).toContain('Preview')

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260))
    })
    expect(onPreview).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'pdf' }),
      expect.anything()
    )
    expect(container.querySelector('[data-export-preview-page="1"]')).not.toBeNull()

    await act(async () => {
      click(container, '[data-export-format="png"]')
    })
    expect(text(container)).toContain('Resolution')
    expect(text(container)).toContain('Merge pages')

    await act(async () => {
      click(container, '[data-export-action="destination"]')
    })
    expect(onChooseDestination).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'png', ppi: 144 })
    )
    expect(text(container)).toContain('/exports')

    await act(async () => {
      click(container, '[data-export-action="run"]')
    })
    expect(onExport).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'png', ppi: 144 }),
      { kind: 'directory', path: '/exports' },
      true,
      expect.anything()
    )
    expect(text(container)).toContain('Exported 1 file')
  })

  test('ignores a delayed preview from the previously selected format', async () => {
    const pdfPreview = createDeferred<{
      kind: 'pages'
      pages: Array<{ pageNumber: number; imageData: string }>
    }>()
    const pngPreview = createDeferred<{
      kind: 'pages'
      pages: Array<{ pageNumber: number; imageData: string }>
    }>()
    const calls: Array<{ format: string; signal: AbortSignal }> = []
    const onPreview = vi.fn((settings: { format: string }, signal?: AbortSignal) => {
      if (signal) calls.push({ format: settings.format, signal })
      return settings.format === 'pdf' ? pdfPreview.promise : pngPreview.promise
    })
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={vi.fn(async () => null)}
          onExport={vi.fn(async () => ({ paths: [] }))}
          onPreview={onPreview}
        />
      )
    })
    await vi.waitFor(() => expect(calls.some(({ format }) => format === 'pdf')).toBe(true))
    await act(async () => {
      click(container, '[data-export-format="png"]')
    })
    await vi.waitFor(() => expect(calls.some(({ format }) => format === 'png')).toBe(true))
    await act(async () => {
      pngPreview.resolve({
        kind: 'pages',
        pages: [{ pageNumber: 2, imageData: 'data:image/png;base64,cG5n' }]
      })
      await Promise.resolve()
    })
    expect(calls.find(({ format }) => format === 'pdf')?.signal.aborted).toBe(true)
    expect(container.querySelector('[data-export-preview-page="2"]')).not.toBeNull()

    await act(async () => {
      pdfPreview.resolve({
        kind: 'pages',
        pages: [{ pageNumber: 1, imageData: 'data:image/png;base64,cGRm' }]
      })
      await Promise.resolve()
    })
    expect(container.querySelector('[data-export-preview-page="2"]')).not.toBeNull()
    expect(container.querySelector('[data-export-preview-page="1"]')).toBeNull()
  })

  test('renders HTML output and lets the user inspect its source', async () => {
    const html = '<!doctype html><html><body><h1>Rendered export</h1></body></html>'
    const onPreview = vi.fn(async () => ({ kind: 'text' as const, text: html }))
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={vi.fn(async () => null)}
          onExport={vi.fn(async () => ({ paths: [] }))}
          onPreview={onPreview}
        />
      )
    })

    await act(async () => {
      click(container, '[data-export-format="html"]')
      await vi.waitFor(() => expect(onPreview).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'html' }),
        expect.anything()
      ))
    })

    const frame = container.querySelector<HTMLIFrameElement>(
      'iframe[title="html export preview"]'
    )
    expect(frame).toBeInstanceOf(HTMLIFrameElement)
    expect(frame?.getAttribute('srcdoc')).toContain('<h1>Rendered export</h1>')

    await act(async () => {
      const sourceTab = Array.from(container.querySelectorAll('[role="tab"]')).find(
        (element) => element.textContent?.includes('Source')
      )
      if (!(sourceTab instanceof HTMLElement)) {
        throw new Error('Missing export source tab')
      }
      sourceTab.click()
    })

    expect(container.querySelector('.exportTextPreview')?.textContent).toBe(html)
  })

  test('offers document-aware Typst Eval separately from legacy Query', async () => {
    const onPreview = vi.fn(async () => ({
      kind: 'text' as const,
      text: '[\n  "Introduction"\n]',
      warnings: []
    }))
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={vi.fn(async () => null)}
          onExport={vi.fn(async () => ({ paths: [] }))}
          onPreview={onPreview}
        />
      )
    })

    expect(container.querySelector('[data-export-format="query"]')).not.toBeNull()
    await act(async () => {
      click(container, '[data-export-format="eval"]')
    })

    expect(text(container)).toContain('Typst expression')
    expect(container.querySelector<HTMLInputElement>('[data-export-eval-expression]')?.value)
      .toBe('query(heading)')
    await act(async () => {
      await vi.waitFor(() => expect(onPreview).toHaveBeenCalledWith(
        expect.objectContaining({
          format: 'eval',
          evalExpression: 'query(heading)',
          evalFormat: 'json'
        }),
        expect.anything()
      ))
    })
  })

  test('states the PPTX editability boundary and reports vector fallbacks', async () => {
    const onPreview = vi.fn(async (settings: { format: string }) => ({
      kind: 'pages' as const,
      pages: [{ pageNumber: 1, imageData: 'data:image/png;base64,cG5n' }],
      presentation: settings.format === 'pptx-editable'
        ? {
            mode: 'editable' as const,
            editableTextCount: 7,
            editableShapeCount: 4,
            editableLinkCount: 3,
            fallbackTextCount: 2,
            fallbackShapeCount: 5,
            warnings: ['Math stays in the vector background.']
          }
        : undefined
    }))
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={vi.fn(async () => null)}
          onExport={vi.fn(async () => ({ paths: [] }))}
          onPreview={onPreview}
        />
      )
    })

    expect(container.querySelectorAll('[data-export-format="pptx"]')).toHaveLength(1)
    expect(container.querySelector('[data-export-format="pptx-visual"]')).toBeNull()
    expect(container.querySelector('[data-export-format="pptx-editable"]')).toBeNull()
    expect(text(container)).not.toContain('PPTX (Visual Fidelity)')
    expect(text(container)).not.toContain('PPTX (Editable, Experimental)')

    await act(async () => {
      click(container, '[data-export-format="pptx"]')
    })
    await act(async () => {
      await vi.waitFor(() => expect(onPreview).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'pptx-editable' }),
        expect.anything()
      ))
    })

    expect(container.querySelector<HTMLSelectElement>('[data-export-pptx-mode]')?.value)
      .toBe('editable')

    expect(text(container)).toContain(
      'Text, simple inline math, safe images/shapes, and supported links become editable'
    )
    expect(text(container)).toContain(
      'Editable text runs: 7 · Editable shapes: 4 · Editable links: 3 · Vector fallback · Text: 2 · Shapes: 5'
    )
    expect(text(container)).toContain('Math stays in the vector background.')
  })

  test('lets a long-running export be cancelled without reporting a false failure', async () => {
    let exportSignal: AbortSignal | undefined
    const onExport = vi.fn((
      _settings: unknown,
      _destination: unknown,
      _reveal: boolean,
      signal?: AbortSignal
    ) => {
      exportSignal = signal
      return new Promise<{ paths: string[] }>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    })
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={vi.fn(async () => null)}
          onExport={onExport}
          onPreview={vi.fn(async () => ({ kind: 'pages' as const, pages: [] }))}
        />
      )
    })

    await act(async () => click(container, '[data-export-action="run"]'))
    expect(exportSignal?.aborted).toBe(false)
    expect(text(container)).toContain('Cancel')

    await act(async () => {
      click(container, '[data-export-action="run"]')
      await Promise.resolve()
    })
    expect(exportSignal?.aborted).toBe(true)
    expect(text(container)).not.toContain('Presentation export cancelled')
  })
})

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector(selector)
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing element: ${selector}`)
  }
  element.click()
}

function setSelectValue(select: HTMLSelectElement | null, value: string): void {
  if (!select) throw new Error('Missing PPTX mode selector')
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value'
  )?.set
  setter?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function text(container: HTMLElement): string {
  return container.textContent?.replace(/\s+/gu, ' ').trim() ?? ''
}

function createDeferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve
  })
  return { promise, resolve }
}
