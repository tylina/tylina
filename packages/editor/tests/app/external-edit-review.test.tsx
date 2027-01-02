// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { ExternalEditReviewDialog } from '../../src/document-tools/review-dialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

function setup(before = '原稿\r\n', after = '修订\r\n') {
  const mount = document.createElement('div'), trigger = document.createElement('button')
  document.body.append(trigger, mount)
  trigger.focus()
  const root = createRoot(mount), decision = vi.fn()
  const offer = { id: 'current', file: '章节.typ', before, after }
  act(() => root.render(<ExternalEditReviewDialog offer={offer} workspaceLabel="稿件" onDecision={decision} />))
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  const [decline, apply] = dialog.querySelectorAll<HTMLButtonElement>('footer button')
  return { dialog, decision, apply, decline, trigger, cleanup() { act(() => root.unmount()); mount.remove() } }
}

test('review shows exact changed lines, focuses its heading and requires explicit Apply', () => {
  const ui = setup()
  try {
    expect(ui.dialog.textContent).toContain('稿件 / 章节.typ')
    expect(ui.dialog.querySelector('[data-kind="removed"] code')?.textContent).toBe('原稿CRLF')
    expect(ui.dialog.querySelector('[data-kind="added"] code')?.textContent).toBe('修订CRLF')
    expect(document.activeElement).toBe(ui.dialog.querySelector('h2'))
    expect(ui.decision).not.toHaveBeenCalled()
    act(() => { ui.apply.click(); ui.apply.click() })
    expect(ui.decision).toHaveBeenCalledExactlyOnceWith('current', true)
  } finally { ui.cleanup(); ui.trigger.remove() }
})

test('Escape declines once, ignores an IME Escape and restores focus', () => {
  const ui = setup()
  const escape = (isComposing: boolean) => document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing }))
  try {
    act(() => escape(true))
    expect(ui.decision).not.toHaveBeenCalled()
    act(() => { escape(false); ui.decline.click(); ui.apply.click() })
    expect(ui.decision).toHaveBeenCalledExactlyOnceWith('current', false)
  } finally { ui.cleanup(); expect(document.activeElement).toBe(ui.trigger); ui.trigger.remove() }
})

test('Apply is disabled when the exact source comparison cannot be displayed', () => {
  const ui = setup('a\n'.repeat(50_001), 'replacement\n')
  try {
    expect(ui.dialog.querySelector('[data-kind="unavailable"]')).not.toBeNull()
    expect(ui.apply.disabled).toBe(true)
    act(() => ui.apply.click())
    expect(ui.decision).not.toHaveBeenCalled()
    act(() => ui.decline.click())
    expect(ui.decision).toHaveBeenCalledExactlyOnceWith('current', false)
  } finally { ui.cleanup(); ui.trigger.remove() }
})

test('a new proposal gets a fresh explicit decision and never reuses the last approval', () => {
  const mount = document.createElement('div')
  document.body.append(mount)
  const root = createRoot(mount), decision = vi.fn()
  const render = (id: string) => act(() => root.render(
    <ExternalEditReviewDialog offer={{ id, file: 'chapter.typ', before: 'old', after: id }} workspaceLabel="Draft" onDecision={decision} />
  ))
  const approve = () => act(() => document.querySelector<HTMLButtonElement>('[role="dialog"] footer button:last-child')!.click())
  try {
    render('first')
    approve()
    render('second')
    expect(decision.mock.calls).toEqual([['first', true]])
    expect(document.activeElement).toBe(document.querySelector('[role="dialog"] h2'))
    approve()
    expect(decision.mock.calls).toEqual([['first', true], ['second', true]])
  } finally { act(() => root.unmount()); mount.remove() }
})
