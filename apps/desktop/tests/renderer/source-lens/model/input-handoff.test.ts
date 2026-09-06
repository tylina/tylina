import { describe, expect, test, vi } from 'vitest'
import { SourceLensInputHandoff, type SourceLensHandoffInput } from '../../../../../../packages/editor/src/source-lens/input-handoff'
import type { KeyboardShortcutEvent } from '../../../../../../packages/editor/src/document/keyboard-shortcuts'

const key = (key: string, keyCode: number): KeyboardShortcutEvent => ({
  key, code: key, nativeEvent: { keyCode },
  ctrlKey: false, metaKey: false, altKey: false, shiftKey: false
})

describe('Source Lens native input handoff', () => {
  test('retains text and captured key identity in order until the matching editor attaches', () => {
    const handoff = new SourceLensInputHandoff()
    expect(handoff.insertText('unowned')).toBe(false)
    handoff.begin()
    handoff.insertText('Fast')
    const deletion = key('Backspace', 8)
    handoff.handleKey(deletion, 'mac')
    deletion.key = 'Delete'
    handoff.insertText('er')
    handoff.open(1)
    const target = vi.fn()
    handoff.attach(2, target)
    expect(target).not.toHaveBeenCalled()
    const detach = handoff.attach(1, target)
    expect(target.mock.calls.map(([input]) => input)).toEqual([
      { kind: 'text', text: 'Fast' },
      { kind: 'key', event: expect.objectContaining({ key: 'Backspace', keyCode: 8 }) },
      { kind: 'text', text: 'er' }
    ])
    detach()
    handoff.attach(1, target)
    expect(target).toHaveBeenCalledTimes(3)
  })

  test('drops cancelled input and cannot replay the old queue into a replacement session', () => {
    const handoff = new SourceLensInputHandoff()
    handoff.open(1)
    handoff.insertText('first')
    handoff.insertText('stale')
    const received: SourceLensHandoffInput[] = []
    const target = (input: SourceLensHandoffInput) => {
      received.push(input)
      handoff.open(2)
      handoff.attach(2, target)
    }
    const detachOld = handoff.attach(1, target)
    expect(received).toEqual([{ kind: 'text', text: 'first' }])
    detachOld()
    handoff.insertText('second')
    expect(received).toEqual([{ kind: 'text', text: 'first' }, { kind: 'text', text: 'second' }])
    handoff.cancel()
    expect(handoff.isActive()).toBe(false)
    expect(handoff.insertText('late')).toBe(false)
  })

  test('keeps remaining events ordered when the mounted target reattaches during an edit', () => {
    const handoff = new SourceLensInputHandoff()
    handoff.open(1)
    handoff.insertText('first')
    handoff.insertText('second')
    const received: SourceLensHandoffInput[] = []
    const next = (input: SourceLensHandoffInput) => received.push(input)
    handoff.attach(1, (input) => {
      received.push(input)
      handoff.attach(1, next)
      handoff.insertText('third')
    })
    expect(received).toEqual(['first', 'second', 'third'].map((text) => ({ kind: 'text', text })))
  })

  test('keeps clipboard and native dead keys with the browser and Escape with the controller', () => {
    const handoff = new SourceLensInputHandoff()
    handoff.open(1)
    for (const value of ['c', 'x', 'v']) {
      expect(handoff.handleKey({ ...key(value, 0), metaKey: true }, 'mac')).toBe('allow-native')
    }
    expect(handoff.handleKey(key('Dead', 0), 'mac')).toBe('allow-native')
    expect(handoff.handleKey(key('Escape', 27), 'mac')).toBeNull()
    const target = vi.fn()
    handoff.attach(1, target)
    expect(target).not.toHaveBeenCalled()
  })
})
