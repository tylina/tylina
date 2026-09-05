// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  isSourceLensOwnedFocusTarget,
  markSourceLensOwnedPointerInteraction
} from '../../../../../packages/editor/src/source-lens/owned-focus'

afterEach(() => vi.useRealTimers())

describe('Source Lens owned focus', () => {
  test('keeps the Lens active while focus moves into an owned source tool', () => {
    const palette = document.createElement('section')
    const search = document.createElement('input')
    const outside = document.createElement('button')
    palette.dataset.sourceLensOwned = 'true'
    palette.append(search)

    expect(isSourceLensOwnedFocusTarget(search)).toBe(true)
    expect(isSourceLensOwnedFocusTarget(outside)).toBe(false)
  })

  test('keeps the Lens active when an owned pointer press blurs to no focus target', () => {
    vi.useFakeTimers()
    markSourceLensOwnedPointerInteraction()

    expect(isSourceLensOwnedFocusTarget(null)).toBe(true)
    vi.runAllTimers()
    expect(isSourceLensOwnedFocusTarget(null)).toBe(false)
  })
})
