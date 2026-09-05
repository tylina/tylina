// @vitest-environment happy-dom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { useDialogFocus } from '../../../../../packages/editor/src/app/use-dialog-focus'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

test('a dialog keeps its current field across parent updates and closes with the latest callback', () => {
  const container = document.createElement('div')
  const trigger = document.createElement('button')
  document.body.append(trigger, container)
  trigger.focus()
  const root = createRoot(container)
  function Dialog({ close }: { close(): void }) {
    const ref = useRef<HTMLDivElement>(null)
    useDialogFocus(true, ref, close)
    return <div ref={ref} role="dialog" aria-modal="true"><input aria-label="first" /><input aria-label="second" /></div>
  }
  const before = vi.fn()
  const after = vi.fn()
  try {
    act(() => root.render(<Dialog close={before} />))
    const second = container.querySelector<HTMLInputElement>('[aria-label="second"]')!
    second.focus()
    act(() => root.render(<Dialog close={after} />))
    expect(document.activeElement).toBe(second)
    act(() => second.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(before).not.toHaveBeenCalled()
    expect(after).toHaveBeenCalledOnce()
  } finally {
    act(() => root.unmount())
    expect(document.activeElement).toBe(trigger)
    container.remove(); trigger.remove()
  }
})

test('a dialog returns to the visible menu replacement when its invoking menu collapses', () => {
  const container = document.createElement('div')
  const navigation = document.createElement('nav')
  const original = document.createElement('button')
  const compact = document.createElement('button')
  compact.id = 'compact-menu'
  navigation.dataset.focusReturnTarget = compact.id
  navigation.append(original)
  document.body.append(navigation, compact, container)
  original.focus()
  const root = createRoot(container)
  function Dialog() {
    const ref = useRef<HTMLDivElement>(null)
    useDialogFocus(true, ref, () => {})
    return <div ref={ref} role="dialog" aria-modal="true"><input /></div>
  }
  act(() => root.render(<Dialog />))
  navigation.hidden = true
  vi.spyOn(original, 'getClientRects').mockReturnValue([] as unknown as DOMRectList)
  act(() => root.unmount())
  try { expect(document.activeElement).toBe(compact) }
  finally { container.remove(); navigation.remove(); compact.remove() }
})
