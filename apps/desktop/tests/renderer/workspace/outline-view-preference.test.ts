// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest'

import {
  OUTLINE_SIDEBAR_VIEW_STORAGE_KEY,
  createInitialOutlineSidebarViewPreferences,
  persistOutlineSidebarViewPreferences,
  resolveOutlineSidebarView
} from '../../../../../packages/editor/src/workspace/outline-view-preference'

describe('Outline sidebar view preferences', () => {
  beforeEach(() => window.localStorage.clear())

  test('uses mode defaults until the user makes an explicit choice', () => {
    const preferences = createInitialOutlineSidebarViewPreferences()

    expect(preferences).toEqual({ document: null, slides: null })
    expect(resolveOutlineSidebarView(preferences, 'document')).toBe('outline')
    expect(resolveOutlineSidebarView(preferences, 'slides')).toBe('thumbnails')
  })

  test('persists independent Document and Slides choices', () => {
    persistOutlineSidebarViewPreferences({
      document: 'thumbnails',
      slides: 'outline'
    })

    expect(createInitialOutlineSidebarViewPreferences()).toEqual({
      document: 'thumbnails',
      slides: 'outline'
    })
  })

  test('rejects a partially invalid stored preference', () => {
    window.localStorage.setItem(
      OUTLINE_SIDEBAR_VIEW_STORAGE_KEY,
      JSON.stringify({ document: 'thumbnails', slides: 'invalid' })
    )

    expect(createInitialOutlineSidebarViewPreferences()).toEqual({
      document: null,
      slides: null
    })
  })
})
