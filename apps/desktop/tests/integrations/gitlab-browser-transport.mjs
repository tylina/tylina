import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

if (process.env.TYLINA_GITLAB_LIVE !== '1') throw new Error('Set TYLINA_GITLAB_LIVE=1 for read-only public GitLab acceptance')
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'integrations/deepseek-harness/plugin/package.json'))
const { chromium } = createRequire(join(root, 'apps/web/package.json'))('@playwright/test')
const bundle = await require('esbuild').build({ entryPoints: [join(root, 'packages/repository/src/gitlab.ts')],
  bundle: true, platform: 'browser', format: 'iife', globalName: 'TylinaGitLabAcceptance', write: false, target: 'es2022' })
const browser = await chromium.launch({ headless: Boolean(process.env.CI) })
const temporary = mkdtempSync(join(tmpdir(), 'tylina-gitlab-browser-'))
try {
  const page = await browser.newPage()
  // Inject the adapter under development into a real HTTPS context. This proves transport and CORS,
  // not a released application feature or the still-pending repository-selection UI.
  await page.goto('https://tylina.github.io/app/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(async () => {
    const client = new TylinaGitLabAcceptance.GitLabRepositoryClient()
    const signal = AbortSignal.timeout(120_000)
    const revision = await client.resolve({ url: 'https://gitlab.com/nathan-ed/typst-package-taskize' }, signal)
    const result = await client.checkout(revision, { files: 512, fileBytes: 8 * 1024 * 1024, totalBytes: 32 * 1024 * 1024 }, signal)
    return { checkout: result.checkout, bytes: result.files.reduce((total, file) => total + file.bytes.length, 0) }
  })
  const git = (...args) => execFileSync('git', args, { cwd: temporary, encoding: 'utf8', timeout: 60_000 }).trim()
  git('init', '-q')
  git('fetch', '-q', '--depth=1', result.checkout.url, result.checkout.commit)
  assert.equal(git('rev-parse', 'FETCH_HEAD^{tree}'), result.checkout.tree)
  console.log(`PASS: HTTPS browser fetched ${result.checkout.files.length} GitLab files (${result.bytes} bytes) without proxy; native Git confirmed tree ${result.checkout.tree}.`)
} finally {
  await browser.close()
  rmSync(temporary, { recursive: true, force: true })
}
