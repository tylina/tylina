import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { seedElectronWorkspaceSession } from '../../../../benchmarks/electron/workspace-session-fixture.mjs'

const repo = resolve(import.meta.dirname, '../../../..')
const require = createRequire(join(repo, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const temp = mkdtempSync(join(tmpdir(), 'tylina-links-window-'))
const initial = join(temp, 'initial'), origin = join(temp, 'origin'), copies = join(temp, 'copies'), userData = join(temp, 'user-data')
for (const path of [initial, origin, copies, userData]) mkdirSync(path)
writeFileSync(join(initial, 'main.typ'), 'Original document.')
writeFileSync(join(origin, 'main.typ'), 'Cloned workspace $alpha$.')
const git = (...args) => execFileSync('git', ['-C', origin, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
git('init', '-b', 'main'); git('config', 'user.name', 'Window Test'); git('config', 'user.email', 'test@example.test')
git('add', '.'); git('commit', '-m', 'Initial clone fixture'); git('branch', 'feature/math')
const config = join(temp, 'gitconfig')
writeFileSync(config, `[url "${pathToFileURL(origin).href}"]\ninsteadOf = https://github.com/test/project\n`)
seedElectronWorkspaceSession({ fixture: { name: 'Initial workspace', source: 'Original document.' }, mainFilePath: join(initial, 'main.typ'), workspacePath: initial, userDataPath: userData })
const app = await _electron.launch({ executablePath: require('electron'), args: [join(repo, 'apps/desktop/out/main/index.js')],
  env: { ...process.env, TYLINA_USER_DATA_DIR: userData, TYLINA_TINYMIST_SIDECAR: join(repo, 'target/debug/tylina-tinymist'),
    GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' } })
try {
  await app.evaluate(({ dialog }, copies) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [copies] }) }, copies)
  const page = await app.firstWindow()
  await page.waitForSelector('[data-testid="tylina-root"][data-compile-status="success"]', { timeout: 60_000 })
  await page.screenshot({ path: join(temp, 'initial.png') })
  await page.locator('#workspace-library-toggle').click()
  await page.locator('[data-workspace-action="open-repository"]').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[name="dependenciesOnly"]')).toHaveCount(0)
  await expect(dialog.locator('.workspaceLinksIntro')).toContainText(/local copy|本地副本/)
  await page.screenshot({ path: join(temp, 'open-repository.png') })
  await dialog.locator('[name="url"]').fill('https://github.com/test/project')
  await dialog.locator('summary').first().click()
  await dialog.locator('[name="ref"]').fill('feature/math')
  await dialog.locator('[name="main"]').fill('main.typ')
  await dialog.locator('button[type="submit"]').click()
  await expect(dialog).toHaveCount(0, { timeout: 30_000 })
  await expect.poll(async () => (await page.evaluate(() => window.tylina.workspacePersistence.loadSession()))?.currentWorkspaceRootPath,
    { timeout: 20_000 }).toContain('project')
  const root = await page.evaluate(async () => (await window.tylina.workspacePersistence.loadSession()).currentWorkspaceRootPath)
  const status = await page.evaluate((root) => window.tylina.workspaceGit.status(root), root)
  assert.equal(status.repository, true); assert.equal(status.branch, 'feature/math')
  assert.equal(status.staged.length + status.unstaged.length, 0)
  assert.equal(readFileSync(join(root, 'main.typ'), 'utf8'), 'Cloned workspace $alpha$.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.screenshot({ path: join(temp, 'opened.png') })
  console.log(JSON.stringify({ screenshots: temp, root, branch: status.branch, clean: true }, null, 2))
} finally { await app.close() }
