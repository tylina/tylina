import { describe, expect, test } from 'vitest'

import { createMainWindowOptions } from '../../../src/main/application/window'

describe('main application window', () => {
  test('keeps the Electron application menu bar visible', () => {
    const options = createMainWindowOptions({
      preloadPath: 'C:\\tylina\\preload.mjs'
    })

    expect(options.autoHideMenuBar).toBe(false)
    expect(options.frame).not.toBe(false)
    expect(options.webPreferences?.backgroundThrottling).toBe(false)
  })
})
