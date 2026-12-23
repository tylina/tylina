import { defineConfig } from '@playwright/test'

const port = Number(process.env.TYLINA_WEB_TEST_PORT ?? 4181)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid browser test port')
const production = process.env.TYLINA_WEB_PRODUCTION === '1'

export default defineConfig({
  testDir: 'tests/browser', testMatch: production ? ['ui-text-scale.pw.ts', 'ui-text-scale-editing.pw.ts', 'typography-settings.pw.ts', 'compiler-settings.pw.ts', 'preamble-typing.pw.ts', 'mobile-panels.pw.ts', 'agent-views.pw.ts', 'agent-context.pw.ts', 'agent-file-admission.pw.ts', 'agent-session-log.pw.ts', 'agent-skills-live.pw.ts', 'managed-skills.pw.ts', 'mainless-source.pw.ts', 'resource-history.pw.ts', 'file-tree-history.pw.ts', 'relative-dependency-move.pw.ts', 'embedding-directories.pw.ts', 'embedding-files.pw.ts', 'repository-interaction.pw.ts', 'getting-started.pw.ts', 'repository-loading.pw.ts', 'repository-entry.pw.ts', 'compiler-recovery.pw.ts', 'slides-stability.pw.ts', 'page-layout-stability.pw.ts', 'startup-recovery.pw.ts', 'history-recovery.pw.ts', 'gitlab.pw.ts', 'gitlab-public.pw.ts', 'selection-handoff.pw.ts', 'source-admission.pw.ts', 'split-layout.pw.ts', 'help.pw.ts', 'content-import.pw.ts', 'agent-product.pw.ts', 'agent-edit-reveal.pw.ts', 'agent-edit-feedback.pw.ts', 'agent-pi.pw.ts', 'agent-responses.pw.ts', 'agent-effort.pw.ts', 'agent-recovery.pw.ts', 'agent-templates.pw.ts', 'git-pull.pw.ts', 'git.pw.ts', 'links.pw.ts', 'editor.pw.ts', 'navigation-input.pw.ts', 'fonts.pw.ts', 'chrome.pw.ts', 'menus.pw.ts', 'formatting.pw.ts', 'zoom.pw.ts', 'templates.pw.ts', 'template-insertion.pw.ts', 'history.pw.ts', 'git-history.pw.ts', 'github-cache.pw.ts', 'versioning-ux.pw.ts', 'source-diff.pw.ts', 'sidebar-references.pw.ts', 'download-menu.pw.ts', 'presenter.pw.ts', 'exports.pw.ts', 'embedding-production.pw.ts'] : '**/*.pw.ts', workers: 1, timeout: 60_000,
  testIgnore: ['deployment.pw.ts', 'deployment-upgrade.pw.ts', 'site-navigation.pw.ts'],
  outputDir: '../../.benchmarks/web-browser',
  use: { baseURL: `http://127.0.0.1:${port}`, headless: Boolean(process.env.CI), viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: production ? `pnpm preview --host 127.0.0.1 --port ${port} --strictPort` : `pnpm dev --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`, reuseExistingServer: !process.env.CI && !production }
})
