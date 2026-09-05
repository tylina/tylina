import { describe, expect, test } from 'vitest'

import config from '../../../electron.vite.config'

describe('Electron Vite preload configuration', () => {
  test('only leaves native runtime packages external in the main process', () => {
    const external = config.main?.build?.rollupOptions?.external

    expect(external).toEqual(['electron', 'node-pty'])
  })

  test('keeps Electron runtime imports external across preload entry points', () => {
    const external = config.preload?.build?.rollupOptions?.external

    expect(external).toContain('electron')
  })

  test('exposes the Cargo workspace Typst version to the About window', () => {
    expect(config.renderer?.define?.__TYLINA_TYPST_VERSION__).toBe('"0.15.1"')
  })
})
