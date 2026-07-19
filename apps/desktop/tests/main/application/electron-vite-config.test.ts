import { describe, expect, test } from 'vitest'

import config from '../../../electron.vite.config'

describe('Electron Vite preload configuration', () => {
  test('keeps Electron runtime imports external across preload entry points', () => {
    const external = config.preload?.build?.rollupOptions?.external

    expect(external).toContain('electron')
  })

  test('exposes the Cargo workspace Typst version to the About window', () => {
    expect(config.renderer?.define?.__TYLINA_TYPST_VERSION__).toBe('"0.15.0"')
  })
})
