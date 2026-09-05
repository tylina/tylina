// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { QuickInsertRuntime } from '../../../../../packages/editor/src/quick-insert/runtime'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => document.body.replaceChildren())

function createDocumentReuseController() {
  return {
    state: {
      stage: 'ready' as const,
      items: [],
      issue: null,
      activeItemId: null
    },
    open: vi.fn(),
    cancel: vi.fn(),
    insert: vi.fn(async () => true)
  }
}

describe('quick insert runtime', () => {
  test('opens from the desktop command and dispatches filtered choices to existing owners', async () => {
    let show = (): void => undefined
    const stop = vi.fn()
    const stopDocumentReuse = vi.fn()
    const onInsertMarkup = vi.fn()
    const openMath = vi.fn()
    const openFonts = vi.fn()
    const openSymbols = vi.fn()
    const documentReuse = createDocumentReuseController()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert(handler) {
            show = handler
            return stop
          },
          onShowDocumentReuse() {
            return stopDocumentReuse
          }
        }}
        visualTools={{
          math: { open: openMath },
          table: { open: vi.fn() },
          mermaid: { open: vi.fn() },
          quiver: { open: vi.fn() },
          fontPreamble: { openBrowser: openFonts },
          documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: openSymbols }}
        documentReuse={documentReuse}
        sourceLensOwned
        onInsertMarkup={onInsertMarkup}
      />
    ))

    act(() => show())
    expect(container.querySelector('.quickInsertOverlay')?.getAttribute('data-source-lens-owned'))
      .toBe('true')
    expect(container.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('false')
    expect(container.querySelector('.quickInsertHeader')).toBeNull()
    expect(container.querySelector('#quick-insert-heading-1')?.getAttribute('data-tooltip'))
      .toBe('Heading 1')
    expect(documentReuse.open).not.toHaveBeenCalled()
    let input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'visual formula')
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(1)
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(openMath).toHaveBeenCalledOnce()
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    act(() => show())
    input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'heading 2')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(onInsertMarkup).toHaveBeenCalledWith('heading-2')

    act(() => show())
    input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'symbol picker')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(openSymbols).toHaveBeenCalledOnce()

    act(() => show())
    input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'font settings')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(openFonts).toHaveBeenCalledOnce()

    act(() => show())
    input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'reuse this document')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(container.querySelector<HTMLElement>('[role="dialog"]')?.dataset.invocation)
      .toBe('reuse')
    expect(documentReuse.open).toHaveBeenCalledOnce()

    act(() => root.unmount())
    expect(stop).toHaveBeenCalledOnce()
    expect(stopDocumentReuse).toHaveBeenCalledOnce()
  })

  test('opens a reuse-only palette with source-backed examples and inserts the chosen item', async () => {
    let showReuse = (): void => undefined
    const documentReuse = {
      ...createDocumentReuseController(),
      state: {
        stage: 'ready' as const,
        items: [{
          id: 'question-one',
          sourceRevision: 1,
          callee: 'question',
          summary: 'What is the first prime number?',
          range: {
            filePath: '/workspace/main.typ',
            start: {
              path: '/workspace/main.typ',
              line: 4,
              column: 0,
              offset: 20
            },
            end: {
              path: '/workspace/main.typ',
              line: 4,
              column: 24,
              offset: 44
            }
          },
          occurrenceCount: 2
        }, {
          id: 'question-two',
          sourceRevision: 1,
          callee: 'question',
          summary: 'Which set contains zero?',
          range: {
            filePath: '/workspace/main.typ',
            start: {
              path: '/workspace/main.typ',
              line: 12,
              column: 0,
              offset: 90
            },
            end: {
              path: '/workspace/main.typ',
              line: 12,
              column: 20,
              offset: 110
            }
          },
          occurrenceCount: 1
        }, {
          id: 'choices-one',
          sourceRevision: 1,
          callee: 'choices',
          summary: '-1 · 0 · 1 · 6',
          range: {
            filePath: '/workspace/main.typ',
            start: {
              path: '/workspace/main.typ',
              line: 15,
              column: 0,
              offset: 120
            },
            end: {
              path: '/workspace/main.typ',
              line: 15,
              column: 22,
              offset: 142
            }
          },
          occurrenceCount: 1
        }],
        issue: null,
        activeItemId: null
      }
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert: () => () => undefined,
          onShowDocumentReuse: (handler) => {
            showReuse = handler
            return () => undefined
          }
        }}
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() },
          documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={documentReuse}
        sourceLensOwned={false}
        onInsertMarkup={vi.fn()}
      />
    ))

    act(() => showReuse())
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.dataset.invocation).toBe('reuse')
    expect(container.querySelector('.documentReuseHeader')?.textContent)
      .toContain('Reuse from this document')
    expect(container.querySelector<HTMLInputElement>('.documentReuseSearch input')?.placeholder)
      .toBe('Search components or example content')
    expect(documentReuse.open).toHaveBeenCalledOnce()
    expect(
      [...container.querySelectorAll('.documentReuseFamilyList button')]
        .map((button) => button.textContent)
    ).toEqual(expect.arrayContaining([
      expect.stringContaining('question'),
      expect.stringContaining('choices')
    ]))
    const examples = container.querySelectorAll<HTMLButtonElement>(
      '.documentReuseExamples button'
    )
    expect(examples).toHaveLength(2)
    expect(examples[0].textContent).toContain('What is the first prime number?')
    expect(examples[0].textContent).toContain('Line 5')

    await act(async () => examples[1].click())
    expect(documentReuse.insert).toHaveBeenCalledWith('question-two')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(documentReuse.cancel).toHaveBeenCalledOnce()
    act(() => root.unmount())
  })

  test('wraps keyboard navigation and closes on Escape', async () => {
    let show = (): void => undefined
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const button = document.createElement('button')
    document.body.prepend(button)
    button.focus()

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert: (handler) => {
            show = handler
            return () => undefined
          },
          onShowDocumentReuse: () => () => undefined
        }}
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() }, documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={createDocumentReuseController()}
        sourceLensOwned={false}
        onInsertMarkup={vi.fn()}
      />
    ))

    act(() => show())
    const input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })))
    const options = container.querySelectorAll('[role="option"]')
    expect(options.item(options.length - 1).getAttribute('aria-selected')).toBe('true')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(button)

    act(() => root.unmount())
  })

  test('opens from a pointer-owned blank paragraph request without requiring a menu IPC event', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onInsertMarkup = vi.fn()
    const props = {
      visualTools: {
        math: { open: vi.fn() }, table: { open: vi.fn() },
        mermaid: { open: vi.fn() }, quiver: { open: vi.fn() }, documentSetup: { open: vi.fn() }
      } as never,
      symbolPalette: { open: vi.fn() },
      documentReuse: createDocumentReuseController(),
      sourceLensOwned: false,
      onInsertMarkup
    }

    await act(async () => root.render(
      <QuickInsertRuntime {...props} api={undefined} openRequestId={0} />
    ))
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => root.render(
      <QuickInsertRuntime
        {...props}
        api={undefined}
        openRequestId={1}
        openRequestInvocation="blank-line"
      />
    ))
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.dataset.invocation).toBe('blank-line')
    expect(container.querySelector<HTMLInputElement>('.quickInsertSearch input')?.placeholder)
      .toBe('Add to this blank line')
    expect(container.querySelector('.quickInsertGroup')?.getAttribute('data-category'))
      .toBe('structure')
    const options = container.querySelectorAll<HTMLElement>('[role="option"]')
    expect(options.item(0).id).toBe('quick-insert-heading-1')
    expect(options.item(0).getAttribute('aria-selected')).toBe('true')
    const input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(onInsertMarkup).toHaveBeenCalledWith('heading-1')
    act(() => root.unmount())
  })

  test('opens an editable Agent Skill draft from a blank line without sending it', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onOpenAgent = vi.fn(() => true)

    const runtime = (openRequestId: number) => (
      <QuickInsertRuntime
        api={undefined}
        openRequestId={openRequestId}
        openRequestInvocation="blank-line"
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() },
          documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={createDocumentReuseController()}
        sourceLensOwned={false}
        onInsertMarkup={vi.fn()}
        onOpenAgent={onOpenAgent}
      />
    )
    await act(async () => root.render(runtime(0)))
    await act(async () => root.render(runtime(1)))

    const directory = container.querySelector<HTMLButtonElement>(
      '[data-directory="true"]'
    )
    expect(directory?.textContent).toContain('Write with Agent')
    act(() => directory?.click())
    expect(container.querySelector('.quickInsertPalette')?.getAttribute(
      'data-invocation'
    )).toBe('agent')

    const option = container.querySelector<HTMLButtonElement>(
      '[data-agent-skill-id="continue-writing"]'
    )
    expect(option?.textContent).toContain('Continue writing')
    expect(option?.textContent).toContain('Continue in the current voice')

    act(() => option?.click())
    expect(onOpenAgent).toHaveBeenCalledWith('continue-writing')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    act(() => root.unmount())
  })

  test('offers a generic Agent conversation before focused Skills', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onOpenAgent = vi.fn(() => true)

    const runtime = (openRequestId: number) => (
      <QuickInsertRuntime
        api={undefined}
        openRequestId={openRequestId}
        openRequestInvocation="blank-line"
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() },
          documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={createDocumentReuseController()}
        sourceLensOwned={false}
        onInsertMarkup={vi.fn()}
        onOpenAgent={onOpenAgent}
      />
    )
    await act(async () => root.render(runtime(0)))
    await act(async () => root.render(runtime(1)))

    act(() => container.querySelector<HTMLButtonElement>(
      '[data-directory="true"]'
    )?.click())
    const options = container.querySelectorAll<HTMLButtonElement>(
      '.quickInsertGroup[data-category="ai"] [role="option"]'
    )
    expect(options[0]?.id).toBe('quick-insert-agent-prompt')
    expect(options[0]?.textContent).toContain('Chat with Agent')

    act(() => options[0]?.click())
    expect(onOpenAgent).toHaveBeenCalledWith(null)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    act(() => root.unmount())
  })

  test('closes on an outside pointer without blocking the target interaction', async () => {
    let show = (): void => undefined
    const container = document.createElement('div')
    const outside = document.createElement('button')
    document.body.append(container, outside)
    const root = createRoot(container)
    const onOutsidePointerDown = vi.fn()
    outside.addEventListener('pointerdown', onOutsidePointerDown)

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert: (handler) => {
            show = handler
            return () => undefined
          },
          onShowDocumentReuse: () => () => undefined
        }}
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() }, documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={createDocumentReuseController()}
        sourceLensOwned={false}
        onInsertMarkup={vi.fn()}
      />
    ))

    act(() => show())
    await act(async () => {
      outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(onOutsidePointerDown).toHaveBeenCalledOnce()
    act(() => root.unmount())
    outside.remove()
  })

  test('anchors beside the current Document caret instead of using a fixed panel position', async () => {
    let show = (): void => undefined
    const documentSurface = document.createElement('section')
    documentSurface.className = 'documentSurface'
    const caret = document.createElement('span')
    caret.dataset.testid = 'source-caret'
    caret.getBoundingClientRect = () => ({
      x: 200, y: 120, left: 200, top: 120, right: 202, bottom: 138,
      width: 2, height: 18, toJSON: () => undefined
    })
    documentSurface.append(caret)
    document.body.append(documentSurface)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert: (handler) => {
            show = handler
            return () => undefined
          },
          onShowDocumentReuse: () => () => undefined
        }}
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() }, documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={createDocumentReuseController()}
        sourceLensOwned={false}
        activeSurface="document"
        onInsertMarkup={vi.fn()}
      />
    ))

    await act(async () => show())
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.dataset.placement).toBe('below')
    expect(dialog.style.left).toBe('200px')
    expect(dialog.style.top).toBe('146px')
    expect(dialog.style.width).toBe('204px')
    expect(dialog.style.height).toBe('320px')

    const lockedHeight = dialog.style.height
    const input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'visual formula')
    expect(dialog.style.height).toBe(lockedHeight)
    act(() => root.unmount())
    documentSurface.remove()
  })

  test('falls back inside the viewport when the page root owns focus', async () => {
    let show = (): void => undefined
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    document.body.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 1280, bottom: 792,
      width: 1280, height: 792, toJSON: () => undefined
    })

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert: (handler) => {
            show = handler
            return () => undefined
          },
          onShowDocumentReuse: () => () => undefined
        }}
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() }, documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        documentReuse={createDocumentReuseController()}
        sourceLensOwned={false}
        activeSurface="document"
        onInsertMarkup={vi.fn()}
      />
    ))

    await act(async () => show())
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!
    expect(Number.parseFloat(dialog.style.top)).toBeGreaterThanOrEqual(12)
    expect(Number.parseFloat(dialog.style.top) + Number.parseFloat(dialog.style.height))
      .toBeLessThanOrEqual(window.innerHeight - 12)
    expect(Number.parseFloat(dialog.style.height)).toBeGreaterThan(1)

    act(() => root.unmount())
  })
})

async function enterSearch(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
