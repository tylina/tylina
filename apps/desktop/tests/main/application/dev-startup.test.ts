import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

const desktopPackagePath = decodeURIComponent(
  new URL('../../../package.json', import.meta.url).pathname
)

describe('desktop development startup', () => {
  test('builds the release sidecar before electron-vite can open a window', () => {
    const scripts = readDesktopScripts()

    expect(scripts.predev).toBe(
      'pnpm --dir ../.. prepare:tinymist && cargo build --locked --release -p tylina-tinymist'
    )
    expect(scripts.dev).toBe('electron-vite dev')
  })

  test('builds the debug sidecar before starting Rust debug mode', () => {
    const scripts = readDesktopScripts()

    expect(scripts['predev:rust-debug']).toBe(
      'pnpm --dir ../.. prepare:tinymist && cargo build --locked -p tylina-tinymist'
    )
    expect(scripts['dev:rust-debug']).toContain('electron-vite dev')
  })
})

function readDesktopScripts(): Record<string, string> {
  const parsed = JSON.parse(readFileSync(desktopPackagePath, 'utf8')) as {
    scripts?: Record<string, string>
  }
  return parsed.scripts ?? {}
}
