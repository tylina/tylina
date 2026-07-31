import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

const desktopPackagePath = fileURLToPath(
  new URL('../../../package.json', import.meta.url)
)

describe('desktop development startup', () => {
  test('builds the release sidecar with bounded jobs before opening a window', () => {
    const scripts = readDesktopScripts()

    expect(scripts.predev).toBe(
      'pnpm --dir ../.. prepare:tinymist && ' +
      'cargo build --locked --release --jobs 2 -p tylina-tinymist'
    )
    expect(scripts.dev).toBe('electron-vite dev')
  })

  test('builds the debug sidecar with bounded jobs before Rust debug mode', () => {
    const scripts = readDesktopScripts()

    expect(scripts['predev:rust-debug']).toBe(
      'pnpm --dir ../.. prepare:tinymist && ' +
      'cargo build --locked --jobs 2 -p tylina-tinymist'
    )
    expect(scripts['dev:rust-debug']).toContain('electron-vite dev')
  })

  test('sets command environment variables through a cross-platform launcher', () => {
    const scripts = readDesktopScripts()

    expect(scripts['dev:rust-debug']).toMatch(
      /^cross-env TYLINA_TINYMIST_PROFILE=debug /
    )
    expect(scripts['bench:document-renderer']).toMatch(
      /^cross-env TYLINA_RENDER_BENCHMARK=1 /
    )
    expect(scripts['test:lsp-smoke']).toMatch(
      /^cross-env TYLINA_REAL_TINYMIST_LSP_SMOKE=1 /
    )
  })
})

function readDesktopScripts(): Record<string, string> {
  const parsed = JSON.parse(readFileSync(desktopPackagePath, 'utf8')) as {
    scripts?: Record<string, string>
  }
  return parsed.scripts ?? {}
}
