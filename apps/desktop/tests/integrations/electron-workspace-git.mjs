import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const temporary = await mkdtemp(join(tmpdir(), 'tylina-electron-git-'))
const directory = join(temporary, 'repo')
const remote = join(temporary, 'remote.git')
await mkdir(directory)
const mainFile = join(directory, 'main.typ')
const initial = '= Main branch\n\nThe original document.\n'
const feature = '= Feature branch\n\nThe feature version.\n'
const edited = '= Main branch\n\nSaved before switching.\n'
const stagedEdit = '= Main branch\n\nCurrent when staging.\n'
let application

function git(...args) {
  execFileSync('git', ['-C', directory, ...args], { stdio: 'ignore' })
}

try {
  execFileSync('git', ['init', '--quiet', '--bare', remote], { stdio: 'ignore' })
  git('init', '-b', 'main')
  git('config', 'user.name', 'Tylina Test')
  git('config', 'user.email', 'tylina@example.test')
  await writeFile(mainFile, initial)
  git('add', 'main.typ'); git('commit', '-m', 'Initial document')
  git('remote', 'add', 'origin', remote)
  git('push', '--quiet', '--set-upstream', 'origin', 'main')
  git('switch', '-c', 'feature')
  await writeFile(mainFile, feature)
  git('add', 'main.typ'); git('commit', '-m', 'Feature version')
  git('switch', 'main')
  await writeFile(mainFile, initial)

  const env = { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'app-data'),
    TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  delete env.ELECTRON_RUN_AS_NODE
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), mainFile], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const gotIt = page.getByRole('button', { name: 'Got it', exact: true })
  if (await gotIt.isVisible()) await gotIt.click()
  const editorWindowId = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id)
  const control = (request) => application.evaluate(async ({ BrowserWindow, ipcMain }, { request, directory, editorWindowId }) => {
    const window = BrowserWindow.fromId(editorWindowId)
    if (!window) throw new Error('The editor window closed')
    const requestId = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { ipcMain.removeListener('tylina:mcp-control:response', receive); reject(new Error('View control timed out')) }, 8_000)
      const receive = (event, response) => {
        if (event.sender !== window.webContents || response.requestId !== requestId) return
        clearTimeout(timeout)
        ipcMain.removeListener('tylina:mcp-control:response', receive)
        if (!response.ok) reject(new Error(response.error))
        else resolve(response.result)
      }
      ipcMain.on('tylina:mcp-control:response', receive)
      window.webContents.send('tylina:mcp-control:request', { ...request, requestId, workspaceIdentityPath: directory })
    })
  }, { request, directory, editorWindowId })
  await application.evaluate(({ dialog, BrowserWindow }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
    BrowserWindow.getAllWindows()[0].webContents.send('tylina:application-menu:open-workspace-item', 'workspace')
  }, directory)
  await expect.poll(async () => page.evaluate(async () => {
    const session = await window.tylina.workspacePersistence.loadSession()
    return [session.currentWorkspaceRootPath, session.currentRecentEntryKind]
  })).toEqual([directory, 'workspace'])
  await control({ kind: 'set-main-file', mainFileRelativePath: 'main.typ' })
  await control({ kind: 'set-view', change: { target: 'workspace', value: true } })
  await control({ kind: 'set-view', change: { target: 'sidebarTool', value: 'git' } })
  const panel = page.locator('.workspaceSidebarToolPanel').filter({ has: page.locator('.gitPanel') })
  const branchButton = panel.locator('.gitBranchName')
  await expect(branchButton).toHaveAttribute('aria-label', 'Open branch: main')

  await application.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('tylina.display.split-view').click())
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 170, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(edited)
  await branchButton.click()
  const branches = page.getByRole('dialog', { name: 'Open branch', exact: true })
  await branches.getByRole('button', { name: 'feature', exact: true }).click()
  await expect.poll(() => readFile(mainFile, 'utf8')).toBe(edited)
  await expect(branches.getByRole('alert')).toBeVisible()
  await expect(branches).toBeVisible()
  await expect(panel.locator('.gitChangeGroup[aria-label="Changes"] [data-git-path="main.typ"]')).toBeVisible({ timeout: 15_000 })
  assert.equal((await readFile(mainFile, 'utf8')), edited)
  await page.screenshot({ path: join(root, '.benchmarks/electron-git-branches.png') })

  await branches.getByRole('button', { name: 'Close', exact: true }).click()
  await panel.getByRole('button', { name: 'Stage all changes', exact: true }).click()
  await expect(panel.locator('.gitChangeGroup[aria-label="Staged changes"] [data-git-path="main.typ"]')).toBeVisible()
  await panel.getByRole('button', { name: 'Unstage main.typ', exact: true }).click()
  await expect(panel.locator('.gitChangeGroup[aria-label="Changes"] [data-git-path="main.typ"]')).toBeVisible()
  await source.click({ position: { x: 170, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(stagedEdit)
  await panel.getByRole('button', { name: 'Stage all changes', exact: true }).click()
  await expect.poll(() => readFile(mainFile, 'utf8')).toBe(stagedEdit)
  await expect(panel.locator('.gitChangeGroup[aria-label="Staged changes"] [data-git-path="main.typ"]')).toBeVisible()
  await expect(panel.locator('.gitChangeGroup[aria-label="Changes"]')).toHaveCount(0)
  await panel.getByLabel('Commit message', { exact: true }).fill('Save pending editor change')
  await panel.getByRole('button', { name: 'Commit staged changes', exact: true }).click()
  await expect(panel.locator('.gitChangeGroup[aria-label="Changes"]')).toHaveCount(0)
  await expect(panel.locator('.gitChangeGroup[aria-label="Staged changes"]')).toHaveCount(0)
  const localHead = execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const push = panel.getByRole('button', { name: 'Push (1)', exact: true })
  await expect(push).toBeEnabled()
  await push.click()
  await expect.poll(() => execFileSync('git', [
    '--git-dir', remote, 'rev-parse', 'refs/heads/main'
  ], { encoding: 'utf8' }).trim()).toBe(localHead)
  await expect(panel.locator('.gitLocalCommits')).toHaveCount(0)
  await page.screenshot({ path: join(root, '.benchmarks/electron-git-panel.png') })

  const remoteWorktree = join(temporary, 'remote-worktree')
  execFileSync('git', ['clone', '--quiet', '--branch', 'main', remote, remoteWorktree], { stdio: 'ignore' })
  execFileSync('git', ['-C', remoteWorktree, 'config', 'user.name', 'Remote Test'], { stdio: 'ignore' })
  execFileSync('git', ['-C', remoteWorktree, 'config', 'user.email', 'remote@example.test'], { stdio: 'ignore' })
  const remoteEdit = '= Main branch\n\nReviewed before this remote update was applied.\n'
  await writeFile(join(remoteWorktree, 'main.typ'), remoteEdit)
  execFileSync('git', ['-C', remoteWorktree, 'commit', '--quiet', '-am', 'Remote reviewed update'], { stdio: 'ignore' })
  execFileSync('git', ['-C', remoteWorktree, 'push', '--quiet'], { stdio: 'ignore' })
  const remoteHead = execFileSync('git', ['-C', remoteWorktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

  await panel.getByRole('button', { name: 'Pull…', exact: true }).click()
  const pullReview = page.getByRole('dialog', { name: 'Review remote changes', exact: true })
  await expect(pullReview).toBeVisible({ timeout: 20_000 })
  await expect(pullReview).toContainText('main.typ')
  assert.equal(execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), localHead)
  assert.equal(await readFile(mainFile, 'utf8'), stagedEdit)
  await page.screenshot({ path: join(root, '.benchmarks/electron-git-pull-review.png') })
  await pullReview.getByRole('button', { name: 'Apply pull', exact: true }).click()
  await expect(pullReview).toHaveCount(0, { timeout: 20_000 })
  await expect.poll(() => execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()).toBe(remoteHead)
  await expect.poll(() => readFile(mainFile, 'utf8')).toBe(remoteEdit)
  await expect(source).toContainText('Reviewed before this remote update was applied.', { timeout: 20_000 })

  const localConflict = '= Main branch\n\nKeep this local version until conflict resolution.\n'
  await source.click({ position: { x: 170, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(localConflict)
  await expect(panel.locator('.gitChangeGroup[aria-label="Changes"] [data-git-path="main.typ"]'))
    .toBeVisible({ timeout: 15_000 })
  await panel.getByRole('button', { name: 'Stage all changes', exact: true }).click()
  await panel.getByLabel('Commit message', { exact: true }).fill('Local divergent update')
  await panel.getByRole('button', { name: 'Commit staged changes', exact: true }).click()
  await expect(panel.locator('.gitChangeGroup[aria-label="Staged changes"]')).toHaveCount(0)
  const localDivergedHead = execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

  const remoteConflict = '= Main branch\n\nUse this reviewed remote conflict resolution.\n'
  await writeFile(join(remoteWorktree, 'main.typ'), remoteConflict)
  execFileSync('git', ['-C', remoteWorktree, 'commit', '--quiet', '-am', 'Remote divergent update'], { stdio: 'ignore' })
  execFileSync('git', ['-C', remoteWorktree, 'push', '--quiet'], { stdio: 'ignore' })
  const remoteDivergedHead = execFileSync('git', ['-C', remoteWorktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

  await panel.getByRole('button', { name: 'Pull…', exact: true }).click()
  const conflictReview = page.getByRole('dialog', { name: 'Review remote changes', exact: true })
  await expect(conflictReview).toContainText('Conflict', { timeout: 20_000 })
  await conflictReview.getByRole('button', { name: 'Edit result', exact: true }).click()
  const mergeDraft = conflictReview.getByRole('textbox', { name: 'Merge result draft', exact: true })
  await expect(mergeDraft).toBeVisible({ timeout: 20_000 })
  await expect(conflictReview.locator('.gitMergeEditor .view-lines'))
    .toContainText('Keep this local version until conflict resolution.')
  await expect(conflictReview.locator('.gitMergeEditor .view-lines')).not.toContainText('<<<<<<<')
  await expect(mergeDraft).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText(remoteConflict)
  await conflictReview.getByRole('button', { name: 'Use edited result', exact: true }).click()
  await expect(conflictReview).toContainText('All conflicts resolved')
  assert.equal(execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), localDivergedHead)
  assert.equal(await readFile(mainFile, 'utf8'), localConflict)
  await page.screenshot({ path: join(root, '.benchmarks/electron-git-pull-merge-editor.png') })
  await conflictReview.getByRole('button', { name: 'Apply pull', exact: true }).click()
  await expect(conflictReview).toHaveCount(0, { timeout: 20_000 })
  await expect.poll(() => execFileSync('git', [
    '-C', directory, 'rev-parse', 'HEAD'
  ], { encoding: 'utf8' }).trim()).not.toBe(localDivergedHead)
  const mergedParents = execFileSync('git', [
    '-C', directory, 'rev-list', '--parents', '-n', '1', 'HEAD'
  ], { encoding: 'utf8' }).trim().split(' ')
  assert.deepEqual(mergedParents.slice(1), [localDivergedHead, remoteDivergedHead])
  await expect.poll(() => readFile(mainFile, 'utf8')).toBe(remoteConflict)
  await expect(source).toContainText('Use this reviewed remote conflict resolution.', { timeout: 20_000 })

  await panel.getByRole('button', { name: 'View commit history', exact: true }).click()
  const history = page.getByRole('tabpanel', { name: 'Git commits', exact: true })
  await expect(history.locator('.gitHistoryList li').filter({ hasText: 'Save pending editor change' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Version History', exact: true }).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Version History', exact: true })).toHaveCount(0)

  await branchButton.click()
  await page.getByRole('dialog', { name: 'Open branch', exact: true }).getByRole('button', { name: 'feature', exact: true }).click()
  await expect(branchButton).toHaveAttribute('aria-label', 'Open branch: feature', { timeout: 20_000 })
  await expect(source).toContainText('The feature version.', { timeout: 20_000 })
  assert.equal(await readFile(mainFile, 'utf8'), feature)

  await branchButton.click()
  const branchDialog = page.getByRole('dialog', { name: 'Open branch', exact: true })
  await branchDialog.getByLabel('New branch name', { exact: true }).fill('review/new')
  await branchDialog.getByRole('button', { name: 'Create and switch', exact: true }).click()
  await expect(branchButton).toHaveAttribute('aria-label', 'Open branch: review/new', { timeout: 20_000 })
  await page.setViewportSize({ width: 800, height: 900 })
  await branchButton.click()
  await page.screenshot({ path: join(root, '.benchmarks/electron-git-narrow-branches.png') })
  await page.getByRole('dialog', { name: 'Open branch', exact: true }).getByRole('button', { name: 'Close', exact: true }).click()
  await page.setViewportSize({ width: 1280, height: 900 })

  const external = feature + '\nExternal file update.\n'
  await writeFile(mainFile, external)
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.blur()
    window.focus()
  })
  await panel.getByRole('button', { name: 'Refresh changes', exact: true }).click()
  await expect(panel.locator('.gitChangeGroup[aria-label="Changes"] [data-git-path="main.typ"]')).toBeVisible({ timeout: 15_000 })
  await expect(source).toContainText('External file update.', { timeout: 15_000 })
  assert.deepEqual(errors, [])
  console.log('PASS: real Electron Native Git, canonical-save staging, guarded branches, history, upstream push, reviewed fast-forward/conflict pull and refresh')
} finally {
  await application?.close()
  await rm(temporary, { recursive: true, force: true })
}
