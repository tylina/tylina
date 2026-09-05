import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '../desktop/tests/browser', testMatch: '**/*.pw.ts', workers: 1, timeout: 60_000,
  outputDir: '../../.benchmarks/web-browser',
  use: { baseURL: 'http://127.0.0.1:4181', headless: Boolean(process.env.CI), viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'pnpm dev --port 4181 --strictPort', url: 'http://127.0.0.1:4181', reuseExistingServer: !process.env.CI }
})
