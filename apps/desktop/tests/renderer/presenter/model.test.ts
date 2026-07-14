import { describe, expect, test } from 'vitest'

import {
  applyPresenterPageAction,
  clampPresenterPageOrdinal,
  firstPresenterPage,
  isLandscapePresenterPage,
  mapPresenterKeyboardShortcut,
  presenterPageNumberToOrdinal
} from '../../../src/renderer/src/presenter/model'

describe('presenter navigation model', () => {
  test('offers presentation chrome only for a landscape rendered page', () => {
    expect(firstPresenterPage([
      { pageIndex: 3, pageSize: { width: 900, height: 1600 } },
      { pageIndex: 0, pageSize: { width: 1600, height: 900 } }
    ])?.pageIndex).toBe(0)
    expect(isLandscapePresenterPage({ pageSize: { width: 1600, height: 900 } })).toBe(true)
    expect(isLandscapePresenterPage({ pageSize: { width: 900, height: 1600 } })).toBe(false)
    expect(isLandscapePresenterPage({ pageSize: { width: 1000, height: 1000 } })).toBe(false)
    expect(isLandscapePresenterPage(undefined)).toBe(false)
  })

  test('clamps zero-based physical page ordinals to the deck', () => {
    expect(clampPresenterPageOrdinal(-4, 5)).toBe(0)
    expect(clampPresenterPageOrdinal(2.9, 5)).toBe(2)
    expect(clampPresenterPageOrdinal(8, 5)).toBe(4)
    expect(clampPresenterPageOrdinal(Number.NaN, 5)).toBe(0)
    expect(clampPresenterPageOrdinal(3, 0)).toBe(0)
  })

  test('applies bounded page navigation without wrapping', () => {
    expect(applyPresenterPageAction({
      currentOrdinal: 0,
      pageCount: 3,
      action: 'previous-page'
    })).toBe(0)
    expect(applyPresenterPageAction({
      currentOrdinal: 1,
      pageCount: 3,
      action: 'next-page'
    })).toBe(2)
    expect(applyPresenterPageAction({
      currentOrdinal: 2,
      pageCount: 3,
      action: 'next-page'
    })).toBe(2)
    expect(applyPresenterPageAction({
      currentOrdinal: 1,
      pageCount: 3,
      action: 'first-page'
    })).toBe(0)
    expect(applyPresenterPageAction({
      currentOrdinal: 1,
      pageCount: 3,
      action: 'last-page'
    })).toBe(2)
  })

  test('converts a one-based jump page number into a bounded ordinal', () => {
    expect(presenterPageNumberToOrdinal(1, 8)).toBe(0)
    expect(presenterPageNumberToOrdinal(5, 8)).toBe(4)
    expect(presenterPageNumberToOrdinal(99, 8)).toBe(7)
    expect(presenterPageNumberToOrdinal(0, 8)).toBe(0)
  })

  test.each([
    ['ArrowLeft', 'previous-page'],
    ['ArrowUp', 'previous-page'],
    ['PageUp', 'previous-page'],
    ['ArrowRight', 'next-page'],
    ['ArrowDown', 'next-page'],
    ['PageDown', 'next-page'],
    [' ', 'next-page'],
    ['Space', 'next-page'],
    ['Enter', 'next-page'],
    ['Home', 'first-page'],
    ['End', 'last-page'],
    ['f', 'toggle-fullscreen'],
    ['F', 'toggle-fullscreen'],
    ['Escape', 'exit-presenter'],
    ['g', 'open-page-jump'],
    ['G', 'open-page-jump']
  ] as const)('maps %s to %s', (key, action) => {
    expect(mapPresenterKeyboardShortcut({ key })).toBe(action)
  })

  test('does not claim modified, composing, or unrelated shortcuts', () => {
    expect(mapPresenterKeyboardShortcut({ key: 'ArrowRight', metaKey: true })).toBeNull()
    expect(mapPresenterKeyboardShortcut({ key: 'g', ctrlKey: true })).toBeNull()
    expect(mapPresenterKeyboardShortcut({ key: 'f', altKey: true })).toBeNull()
    expect(mapPresenterKeyboardShortcut({ key: 'Enter', isComposing: true })).toBeNull()
    expect(mapPresenterKeyboardShortcut({ key: 'x' })).toBeNull()
  })
})
