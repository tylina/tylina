import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: ['browser.spec.ts', 'worker-client.spec.ts', 'font-loading.spec.ts'],
  workers: 1,
  outputDir: '../../.benchmarks/wasm-browser',
  use: { baseURL: 'http://127.0.0.1:4179', headless: Boolean(process.env.CI) },
  webServer: [{
    command: 'node ../../scripts/serve-wasm-smoke.mjs',
    url: 'http://127.0.0.1:4179/tests/browser.html',
    reuseExistingServer: !process.env.CI
  }, {
    command: 'pnpm exec vite --host 127.0.0.1 --port 4180 --strictPort',
    url: 'http://127.0.0.1:4180/tests/worker-client.html',
    reuseExistingServer: !process.env.CI
  }]
})
