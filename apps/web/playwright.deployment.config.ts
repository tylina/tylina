import { defineConfig } from '@playwright/test'

const baseURL = process.env.TYLINA_DEPLOYMENT_URL ?? 'https://tylina.github.io/app/'
export default defineConfig({
  metadata: { publicDeployment: true },
  testDir: 'tests/browser', testMatch: ['ui-text-scale.pw.ts', 'ui-text-scale-editing.pw.ts', 'compiler-settings.pw.ts', 'typography-settings.pw.ts', 'startup-recovery.pw.ts', 'history-recovery.pw.ts',
    'deployment.pw.ts', 'site-navigation.pw.ts', 'agent-pi.pw.ts', 'agent-effort.pw.ts', 'agent-product.pw.ts', 'agent-edit-reveal.pw.ts', 'agent-edit-feedback.pw.ts', 'agent-recovery.pw.ts',
    'gitlab-public.pw.ts', 'repository-interaction.pw.ts', 'slides-stability.pw.ts', 'mobile-panels.pw.ts', 'download-menu.pw.ts', 'fonts.pw.ts'], workers: 1,
  timeout: 180_000, expect: { timeout: 30_000 }, outputDir: '../../.benchmarks/web-deployment',
  use: { baseURL, actionTimeout: 30_000, headless: Boolean(process.env.CI), viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure', trace: 'retain-on-failure' }
})
