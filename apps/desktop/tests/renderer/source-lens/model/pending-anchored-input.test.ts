import { describe, expect, test } from 'vitest'

import {
  applyPendingSourceLensKeyboardEvent,
  createPendingSourceLensInput,
  insertPendingSourceLensText,
  readPendingSourceLensSelectedText
} from '../../../../../../packages/editor/src/source-lens/pending-anchored-input'

const keyEvent = (
  key: string,
  modifiers: Partial<{
    altKey: boolean
    ctrlKey: boolean
    metaKey: boolean
    shiftKey: boolean
  }> = {}
) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...modifiers
})

describe('pending anchored Source Lens input', () => {
  test('keeps the auto-paired math draft and inserts at its live selection', () => {
    const initial = createPendingSourceLensInput('$')
    const inserted = insertPendingSourceLensText(initial, 'x')

    expect(initial).toMatchObject({
      initialValue: '$$',
      value: '$$',
      selection: { anchor: 1, head: 1 }
    })
    expect(inserted).toMatchObject({
      value: '$x$',
      selection: { anchor: 2, head: 2 }
    })
  })

  test('routes navigation, selection, replacement, and grapheme deletion locally', () => {
    let input = insertPendingSourceLensText(
      createPendingSourceLensInput('#'),
      'a👨‍👩‍👧‍👦b'
    )
    input = requireUpdate(applyPendingSourceLensKeyboardEvent(
      input,
      keyEvent('ArrowLeft'),
      'mac'
    ))
    input = requireUpdate(applyPendingSourceLensKeyboardEvent(
      input,
      keyEvent('ArrowLeft', { shiftKey: true }),
      'mac'
    ))

    expect(readPendingSourceLensSelectedText(input)).toBe('👨‍👩‍👧‍👦')
    input = insertPendingSourceLensText(input, '中')
    expect(input.value).toBe('#a中b')

    input = requireUpdate(applyPendingSourceLensKeyboardEvent(
      input,
      keyEvent('Backspace'),
      'mac'
    ))
    expect(input.value).toBe('#ab')
  })

  test('allows native clipboard events and retains finish and history intents', () => {
    const initial = createPendingSourceLensInput('#')
    const inserted = insertPendingSourceLensText(initial, 'value')

    expect(applyPendingSourceLensKeyboardEvent(
      inserted,
      keyEvent('v', { metaKey: true }),
      'mac'
    )).toEqual({ kind: 'allow-native' })
    expect(applyPendingSourceLensKeyboardEvent(
      inserted,
      keyEvent('Enter'),
      'mac'
    )).toEqual({ kind: 'finish' })

    const undone = requireUpdate(applyPendingSourceLensKeyboardEvent(
      inserted,
      keyEvent('z', { metaKey: true }),
      'mac'
    ))
    expect(undone.value).toBe('#')
    const redone = requireUpdate(applyPendingSourceLensKeyboardEvent(
      undone,
      keyEvent('z', { metaKey: true, shiftKey: true }),
      'mac'
    ))
    expect(redone.value).toBe('#value')
  })
})

function requireUpdate(
  result: ReturnType<typeof applyPendingSourceLensKeyboardEvent>
) {
  if (result.kind !== 'update') {
    throw new Error(`Expected a pending input update, received ${result.kind}`)
  }
  return result.input
}
