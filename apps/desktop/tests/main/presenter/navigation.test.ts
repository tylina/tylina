import { describe, expect, test } from 'vitest'

import { applyPresenterCommand } from '../../../src/main/presenter/service'

describe('presenter navigation', () => {
  const state = { currentPage: 2, pageCount: 5 }

  test('moves through physical rendered pages and clamps at deck bounds', () => {
    expect(applyPresenterCommand(state, { kind: 'next' })).toBe(3)
    expect(applyPresenterCommand(state, { kind: 'previous' })).toBe(1)
    expect(applyPresenterCommand(state, { kind: 'first' })).toBe(0)
    expect(applyPresenterCommand(state, { kind: 'last' })).toBe(4)
    expect(applyPresenterCommand(state, { kind: 'jump', page: 99 })).toBe(4)
    expect(applyPresenterCommand(state, { kind: 'jump', page: 0 })).toBe(0)
  })

  test('does not move the page when fullscreen changes', () => {
    expect(applyPresenterCommand(state, { kind: 'toggle-fullscreen' })).toBe(2)
  })
})
