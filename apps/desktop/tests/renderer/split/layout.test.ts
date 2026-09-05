import { describe, expect, test } from 'vitest'

import {
  DEFAULT_SPLIT_SOURCE_RATIO,
  SPLIT_SOURCE_RATIO_STORAGE_KEY,
  clampSplitSourceRatio,
  createSplitSourceRatioFromPointer,
  parseStoredSplitSourceRatio,
  serializeSplitSourceRatio
} from '../../../../../packages/editor/src/split/layout'

describe('split layout model', () => {
  test('derives a source pane ratio from the pointer position inside the split surface', () => {
    expect(
      createSplitSourceRatioFromPointer({
        clientX: 520,
        containerLeft: 100,
        containerWidth: 1000
      })
    ).toBeCloseTo(0.42)
  })

  test('clamps the source pane ratio so neither pane collapses while dragging', () => {
    expect(clampSplitSourceRatio(0.02, 1200)).toBeCloseTo(280 / 1200)
    expect(clampSplitSourceRatio(0.95, 1200)).toBeCloseTo(1 - 360 / 1200)
    expect(clampSplitSourceRatio(0.1, 520)).toBeCloseTo(0.5)
    expect(clampSplitSourceRatio(0.9, 520)).toBeCloseTo(0.5)
  })

  test('round-trips the persisted split ratio without accepting invalid stored values', () => {
    expect(SPLIT_SOURCE_RATIO_STORAGE_KEY).toBe('tylina.split.sourceRatio')
    expect(parseStoredSplitSourceRatio('0.625', 1280)).toBeCloseTo(0.625)
    expect(parseStoredSplitSourceRatio('not-a-number', 1280)).toBe(DEFAULT_SPLIT_SOURCE_RATIO)
    expect(parseStoredSplitSourceRatio(null, 1280)).toBe(DEFAULT_SPLIT_SOURCE_RATIO)
    expect(serializeSplitSourceRatio(0.6254321)).toBe('0.6254')
  })
})
