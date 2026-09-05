import { describe, expect, test } from 'vitest'

import { MonacoCompositionGate } from '../../../../../../packages/editor/src/source-editor/monaco/composition-gate'

describe('MonacoCompositionGate', () => {
  test('keeps one stable identity through preedit and releases it once', () => {
    const gate = new MonacoCompositionGate()

    const first = gate.begin(4)
    expect(gate.isActive).toBe(true)
    expect(gate.begin(7)).toBe(first)
    expect(gate.end()).toEqual({ id: 1, startModelVersion: 4 })
    expect(gate.isActive).toBe(false)
    expect(gate.end()).toBeNull()

    expect(gate.begin(9)).toEqual({ id: 2, startModelVersion: 9 })
  })

  test('cancels without producing a completed composition', () => {
    const gate = new MonacoCompositionGate()
    gate.begin(1)
    gate.cancel()

    expect(gate.isActive).toBe(false)
    expect(gate.end()).toBeNull()
  })
})
