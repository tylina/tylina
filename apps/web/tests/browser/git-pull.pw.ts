import { expect, test, type Page } from '@playwright/test'
import { savedMain, savedWorkspace } from './helpers'
import { gitRemote } from './fixtures/git-remote'
import { panel, group, openGit, append, commit, gitState } from './fixtures/git-ui'

test.use({ trace: 'off', actionTimeout: 15000 })
test.beforeEach(async ({ page }) => { await page.addInitScript(() => {
  localStorage.setItem('tylina.locale', 'en')
  localStorage.setItem('tylina.externalEditAnimation', 'off')
}) })
const review = (page: Page) => page.getByRole('dialog', { name: 'Review remote changes', exact: true })
async function open(page: Page, expected = 'Remote writing.') {
  await page.goto('/?repo=https%3A%2F%2Fgithub.com%2Ftesting%2Fwriting&ref=main&main=main.typ&view=split')
  await expect.poll(() => savedMain(page)).toBe(expected)
  await expect(page.locator('.typst-doc')).toBeVisible()
  await openGit(page)
}
async function stageCommit(page: Page, message: string) {
  await expect(group(page, 'unstaged').locator('li')).not.toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Stage all changes', exact: true }).click()
  await expect(group(page, 'staged').locator('li')).not.toHaveCount(0)
  await commit(page, message)
  await expect(group(page, 'unstaged').locator('li')).toHaveCount(0)
}
async function pull(page: Page) {
  await panel(page).getByRole('button', { name: 'Pull…', exact: true }).click()
  await expect(review(page)).toBeVisible()
}
async function apply(page: Page) {
  await review(page).getByRole('button', { name: 'Apply pull', exact: true }).click()
  await expect(review(page)).toBeHidden()
}
async function connect(page: Page) {
  await panel(page).getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect GitHub', exact: true })
  await dialog.getByLabel('Personal access token', { exact: true }).fill('test-only-credential')
  await dialog.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('pull previews and applies a fast-forward with binary replacement, deletion and continued editing', async ({ page }) => {
  test.setTimeout(150_000)
  const remote = await gitRemote(page)
  remote.update({ 'notes.txt': 'Old notes', 'removed.txt': 'Remove me' })
  try {
    await open(page)
    const incoming = remote.update({ 'main.typ': 'Remote second version.', 'notes.txt': Buffer.from([0, 1, 255]), 'removed.txt': null })
    await pull(page)
    expect(await savedMain(page)).toBe('Remote writing.')
    await expect(review(page)).toContainText('Remote second version.')
    await page.keyboard.press('Escape')
    await expect(panel(page).getByRole('button', { name: 'Pull…', exact: true })).toBeFocused()
    expect((await gitState(page)).state.head.commit).not.toBe(incoming)
    await pull(page); await apply(page)
    await expect.poll(() => savedMain(page)).toBe('Remote second version.')
    await expect(page.getByTestId('monaco-source-editor')).toContainText('Remote second version.')
    await expect(group(page, 'unstaged').locator('li')).toHaveCount(0)
    const workspace = (await savedWorkspace(page))!
    expect(workspace.files[`${workspace.rootPath}/notes.txt`]).toBeUndefined()
    expect(workspace.resources[`${workspace.rootPath}/notes.txt`].contentsBase64).toBe('AAH/')
    expect(workspace.files[`${workspace.rootPath}/removed.txt`]).toBeUndefined()
    expect((await gitState(page)).state.head.commit).toBe(incoming)
    await append(page, '\nAfter the pull.')
    await expect(group(page, 'unstaged').locator('li')).toHaveCount(1)
    await page.reload(); await openGit(page)
    await expect.poll(() => savedMain(page)).toContain('After the pull.')
  } finally { remote.dispose() }
})

test('diverged commits merge in the worker and push both parents with valid Git objects', async ({ page }) => {
  test.setTimeout(180_000)
  const remote = await gitRemote(page)
  const base = '\ufeffFirst\r\n\r\nSecond\r\n\r\nThird\r\n'
  remote.update({ 'main.typ': base })
  try {
    await open(page, base)
    await append(page, '\r\nOur last paragraph.')
    await stageCommit(page, 'Local paragraph')
    const local = (await gitState(page)).state.head.commit
    const incoming = remote.update({ 'main.typ': base.replace('First', 'Remote first') })
    await pull(page)
    await expect(review(page)).toContainText('Create a local merge commit')
    await expect(review(page)).toContainText('Remote first')
    await apply(page)
    await expect.poll(() => savedMain(page)).toBe(base.replace('First', 'Remote first') + '\r\nOur last paragraph.')
    await expect(group(page, 'unstaged').locator('li')).toHaveCount(0)
    const merged = (await gitState(page)).state
    expect(merged.commits.at(-1).parents).toEqual([local, incoming])
    await connect(page)
    await panel(page).getByRole('button', { name: /^Push/ }).click()
    await expect(panel(page).getByRole('region', { name: 'Local commits', exact: true })).toHaveCount(0)
    expect(remote.head()).toBe(merged.head.commit)
    expect(remote.git(['show', 'main:main.typ'])).toContain('Our last paragraph.')
    remote.git(['fsck', '--strict'])
  } finally { remote.dispose() }
})

test('conflict drafts and base comparisons leave source untouched, require a choice and preserve manual CRLF edits', async ({ page }) => {
  test.setTimeout(180_000)
  const remote = await gitRemote(page)
  const base = '\ufeffOriginal\r\n\r\nMiddle\r\n\r\nLast\r\n'
  remote.update({ 'main.typ': base })
  try {
    await open(page, base)
    const source = page.getByTestId('monaco-source-editor')
    await source.click(); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(base.replace('Original', 'Local title'))
    await expect.poll(() => savedMain(page)).toContain('Local title')
    await stageCommit(page, 'My title')
    remote.update({ 'main.typ': base.replace('Original', 'Remote title').replace('Last', 'Remote ending') })
    await pull(page)
    await expect(review(page).getByRole('button', { name: 'Apply pull', exact: true })).toBeDisabled()
    expect(await savedMain(page)).toBe(base.replace('Original', 'Local title'))
    await review(page).getByRole('combobox', { name: 'Compare local with', exact: true }).selectOption('base')
    await expect(review(page).locator('.gitDiffBody')).toContainText('Original')
    await review(page).getByRole('combobox', { name: 'Resolution', exact: true }).selectOption('local')
    await expect(review(page).getByRole('button', { name: 'Apply pull', exact: true })).toBeEnabled()
    await review(page).getByRole('button', { name: 'Edit result', exact: true }).click()
    await expect(review(page).getByRole('button', { name: 'Apply pull', exact: true })).toBeDisabled()
    await expect(review(page).locator('.gitMergeEditor')).toContainText('Remote ending')
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('Resolved together.')
    await expect(review(page).locator('.gitMergeEditor')).toContainText('Resolved together.')
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Z' : 'Control+Z')
    await expect(review(page).locator('.gitMergeEditor')).not.toContainText('Resolved together.')
    expect(await savedMain(page)).toBe(base.replace('Original', 'Local title'))
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+Z' : 'Control+Shift+Z')
    await expect(review(page).locator('.gitMergeEditor')).toContainText('Resolved together.')
    await review(page).getByRole('button', { name: 'Use edited result', exact: true }).click()
    expect(await savedMain(page)).toBe(base.replace('Original', 'Local title'))
    await page.screenshot({ path: '../../.benchmarks/web-git-conflict.png' })
    await page.setViewportSize({ width: 430, height: 820 }); await page.emulateMedia({ colorScheme: 'dark' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await review(page).evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true)
    await expect(review(page).getByRole('button', { name: 'Apply pull', exact: true })).toBeInViewport()
    await expect(review(page).getByRole('button', { name: 'Edit commit author', exact: true })).toBeInViewport()
    await page.screenshot({ path: '../../.benchmarks/web-git-conflict-narrow.png' })
    await review(page).getByRole('button', { name: 'Edit commit author', exact: true }).click()
    await expect(review(page).getByRole('textbox', { name: 'Email', exact: true })).toBeInViewport()
    await apply(page)
    await expect.poll(() => savedMain(page)).toBe(base.replace('Original', 'Local title').replace('Last', 'Remote ending') + 'Resolved together.')
    await expect(group(page, 'unstaged').locator('li')).toHaveCount(0)
  } finally { remote.dispose() }
})

test('branch navigation preserves each working copy and a delayed fetch cannot overwrite new typing', async ({ page }) => {
  test.setTimeout(180_000)
  const remote = await gitRemote(page)
  remote.git(['branch', 'feature/slides'])
  remote.update({ 'main.typ': 'Branch writing.' }, 'feature/slides')
  try {
    await open(page)
    await append(page, '\nUncommitted main draft.')
    await panel(page).getByRole('button', { name: 'Open branch: main', exact: true }).click()
    const branches = page.getByRole('dialog', { name: 'Open branch', exact: true })
    await branches.getByLabel('Find a branch', { exact: true }).fill('slides')
    await branches.getByRole('button', { name: 'feature/slides', exact: true }).click()
    await expect.poll(() => savedMain(page)).toBe('Branch writing.')
    await openGit(page)
    await panel(page).getByRole('button', { name: 'Open branch: feature/slides', exact: true }).click()
    await branches.getByRole('button', { name: 'main', exact: true }).click()
    await expect.poll(() => savedMain(page)).toContain('Uncommitted main draft.')
    await openGit(page); await stageCommit(page, 'Retain main draft')
    const before = (await gitState(page)).state.head.commit
    remote.update({ 'remote.txt': 'Independent update' })
    let release!: () => void, reached!: () => void
    const requested = new Promise<void>((resolve) => { reached = resolve })
    const response = new Promise<void>((resolve) => { release = resolve })
    await page.route('https://api.github.com/repos/testing/writing/compare/**', async (route) => { reached(); await response; await route.fallback() })
    await panel(page).getByRole('button', { name: 'Pull…', exact: true }).click()
    await requested
    await append(page, '\nTyped while fetching.')
    release()
    await expect(review(page)).toBeVisible()
    await review(page).getByRole('button', { name: 'Apply pull', exact: true }).click()
    await expect(review(page).getByRole('alert')).toContainText('files changed after this preview')
    expect((await gitState(page)).state.head.commit).toBe(before)
    expect(await savedMain(page)).toContain('Typed while fetching.')
    await page.keyboard.press('Escape')
    await expect(review(page)).toBeHidden()
  } finally { remote.dispose() }
})

test('an explicitly reviewed removal of main opens the workspace without recreating the deleted file', async ({ page }) => {
  test.setTimeout(120_000)
  const remote = await gitRemote(page)
  try {
    await open(page)
    remote.update({ 'main.typ': null, 'replacement.typ': 'A new main can be chosen.' })
    await pull(page); await apply(page)
    await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBeNull()
    const workspace = (await savedWorkspace(page))!
    expect(workspace.files[`${workspace.rootPath}/main.typ`]).toBeUndefined()
    await expect(page.locator('.typst-doc')).toBeHidden()
    await page.reload()
    await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBeNull()
    await expect(page.locator('.typst-doc')).toBeHidden()
    expect((await savedWorkspace(page))!.files[`${workspace.rootPath}/main.typ`]).toBeUndefined()
    await openGit(page)
    await panel(page).getByRole('button', { name: 'View commit history', exact: true }).click()
    const history = page.getByRole('dialog', { name: 'Version History', exact: true })
    await expect(history.locator('.gitCommitSubject h3')).toHaveText('Remote edit')
    await expect(history.getByRole('tab', { name: 'Edit history', exact: true })).toBeDisabled()
    const commits = history.getByRole('tab', { name: 'Git commits', exact: true })
    await commits.focus(); await page.keyboard.press('Home')
    await expect(commits).toBeFocused()
    await expect(history).toBeVisible()
    await history.getByRole('button', { name: 'Deleted main.typ', exact: true }).click()
    await expect(history.locator('.workspaceHistoryDiff')).toContainText('Remote writing.')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await savedWorkspace(page))?.mainFilePath).toBeNull()
  } finally { remote.dispose() }
})
