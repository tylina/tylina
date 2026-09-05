// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { DocumentCopyPicker } from '../../../../../packages/editor/src/clipboard/document-copy-picker'

const session = {
  filePath: '/untitled/main.typ',
  start: 10,
  end: 22,
  sourceRevision: 3,
  activeChoice: 'exact' as const,
  exact: { source: 'test], [text', plainText: 'test], [text' },
  complete: {
    source: '#table(columns: 2, [test], [text])',
    plainText: 'test\ttext'
  }
}

describe('document copy picker', () => {
  let container: HTMLDivElement | null = null

  afterEach(() => {
    container?.remove()
    container = null
  })

  test('keeps exact copy active and offers the complete structure without changing selection', () => {
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onSelect = vi.fn()
    act(() => {
      root.render(
        <DocumentCopyPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="zh-CN"
          onSelect={onSelect}
          onDismiss={vi.fn()}
        />
      )
    })

    const buttons = Array.from(container.querySelectorAll('button'))
    expect(buttons.map((button) => button.textContent)).toEqual(['当前片段', '完整结构'])
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false')
    act(() => buttons[1].click())
    expect(onSelect).toHaveBeenCalledWith('complete')
    act(() => root.unmount())
  })

  test('dismisses on the next outside interaction', () => {
    container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const onDismiss = vi.fn()
    act(() => {
      root.render(
        <DocumentCopyPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={vi.fn()}
          onDismiss={onDismiss}
        />
      )
    })

    act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(onDismiss).toHaveBeenCalledOnce()
    act(() => root.unmount())
  })

  test('supports keyboard entry, toolbar navigation, and focus restoration', () => {
    const surface = document.createElement('div')
    container = surface
    surface.className = 'documentSurface'
    const returnFocus = document.createElement('button')
    const mount = document.createElement('div')
    surface.append(returnFocus, mount)
    document.body.append(surface)
    returnFocus.focus()
    const root = createRoot(mount)
    const onDismiss = vi.fn()
    act(() => {
      root.render(
        <DocumentCopyPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={vi.fn()}
          onDismiss={onDismiss}
        />
      )
    })

    const buttons = Array.from(mount.querySelectorAll('button'))
    act(() => {
      returnFocus.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true
      }))
    })
    expect(document.activeElement).toBe(buttons[0])
    expect(onDismiss).not.toHaveBeenCalled()

    act(() => {
      buttons[0].dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true
      }))
    })
    expect(document.activeElement).toBe(buttons[1])

    act(() => {
      buttons[1].dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true
      }))
    })
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(returnFocus)
    act(() => root.unmount())
  })

  test('returns Escape focus to Document when the previous input bridge was removed', () => {
    const surface = document.createElement('div')
    container = surface
    surface.className = 'documentSurface'
    surface.tabIndex = 0
    const mount = document.createElement('div')
    surface.append(mount)
    document.body.append(surface)
    const root = createRoot(mount)
    const onDismiss = vi.fn()
    function DismissablePicker() {
      const [open, setOpen] = useState(true)
      if (!open) return null
      return (
        <DocumentCopyPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={vi.fn()}
          onDismiss={() => {
            onDismiss()
            setOpen(false)
          }}
        />
      )
    }
    act(() => {
      root.render(<DismissablePicker />)
    })

    const choice = mount.querySelector('button')
    act(() => choice?.focus())
    act(() => {
      choice?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true
      }))
    })

    expect(onDismiss).toHaveBeenCalledOnce()
    expect(mount.querySelector('[data-testid="document-copy-picker"]')).toBeNull()
    expect(document.activeElement).toBe(surface)
    act(() => root.unmount())
  })

  test('returns focus to Document when a focused choice dismisses the picker', () => {
    const surface = document.createElement('div')
    container = surface
    surface.className = 'documentSurface'
    surface.tabIndex = 0
    const mount = document.createElement('div')
    surface.append(mount)
    document.body.append(surface)
    const root = createRoot(mount)
    function DismissablePicker() {
      const [open, setOpen] = useState(true)
      if (!open) return null
      return (
        <DocumentCopyPicker
          session={session}
          anchorBox={{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }}
          pageSize={{ width: 100, height: 100 }}
          locale="en"
          onSelect={() => setOpen(false)}
          onDismiss={() => setOpen(false)}
        />
      )
    }
    act(() => {
      root.render(<DismissablePicker />)
    })

    const choice = mount.querySelector('button')
    act(() => choice?.focus())
    act(() => choice?.click())

    expect(mount.querySelector('[data-testid="document-copy-picker"]')).toBeNull()
    expect(document.activeElement).toBe(surface)
    act(() => root.unmount())
  })
})
