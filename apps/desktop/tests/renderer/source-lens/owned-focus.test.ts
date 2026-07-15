// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import { isSourceLensOwnedFocusTarget } from '../../../src/renderer/src/source-lens/owned-focus'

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
})
