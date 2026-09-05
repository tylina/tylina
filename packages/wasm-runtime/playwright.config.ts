import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: 'browser.spec.ts',
  outputDir: '../../.benchmarks/wasm-browser',
  use: { baseURL: 'http://127.0.0.1:4179', headless: Boolean(process.env.CI) },
  webServer: {
    command: 'node ../../scripts/serve-wasm-smoke.mjs',
    url: 'http://127.0.0.1:4179/tests/browser.html',
    reuseExistingServer: !process.env.CI
  }
})
