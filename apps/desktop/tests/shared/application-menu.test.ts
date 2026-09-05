import { describe, expect, test } from 'vitest'

import {
  DEFAULT_APPLICATION_MENU_DISPLAY_STATE,
  normalizeApplicationMenuDisplayState
} from '@tylina/editor-host/application-menu'

describe('application menu display state', () => {
  test('defaults Slides Mode off and validates it with the other renderer display state', () => {
    expect(DEFAULT_APPLICATION_MENU_DISPLAY_STATE.slidesMode).toBe(false)
    expect(normalizeApplicationMenuDisplayState({
      splitView: true,
      slidesMode: true,
      sidebarVisible: false,
      agentVisible: true,
      terminalVisible: true
    })).toEqual({
      splitView: true,
      slidesMode: true,
      sidebarVisible: false,
      agentVisible: true,
      terminalVisible: true
    })
    expect(normalizeApplicationMenuDisplayState({
      splitView: true,
      sidebarVisible: false,
      agentVisible: true,
      terminalVisible: true
    })).toBeNull()
  })
})
