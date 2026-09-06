import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '../desktop/tests/browser', testMatch: 'deployment-upgrade.pw.ts', workers: 1,
  timeout: 180_000, expect: { timeout: 30_000 }, outputDir: '../../.benchmarks/web-upgrade',
  use: { headless: Boolean(process.env.CI), viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure', trace: 'retain-on-failure' }
})
