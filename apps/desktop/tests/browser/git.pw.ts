import { expect, test, type Page } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'
import { gitRemote } from './fixtures/git-remote'

test.use({ trace: 'off' })
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en')) })
const panel = (page: Page) => page.locator('.gitPanel')
const group = (page: Page, area: 'staged' | 'unstaged') => panel(page).getByRole('region', { name: area === 'staged' ? 'Staged changes' : 'Changes', exact: true })
async function openGit(page: Page) { await webMenuAction(page, 'File', 'Git'); await expect(panel(page)).toBeVisible() }
async function append(page: Page, text: string) {
  if (!await page.getByTestId('monaco-source-editor').isVisible()) await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText(text)
  await expect.poll(() => savedMain(page)).toContain(text)
}
async function commit(page: Page, message: string) {
  await panel(page).getByLabel('Commit message', { exact: true }).fill(message)
  await panel(page).getByRole('button', { name: 'Commit staged changes', exact: true }).click()
  if (await panel(page).getByLabel('Name', { exact: true }).isVisible()) {
    await panel(page).getByLabel('Name', { exact: true }).fill('Tylina writer')
    await panel(page).getByLabel('Email', { exact: true }).fill('writer@example.com')
    await panel(page).getByRole('button', { name: 'Commit staged changes', exact: true }).click()
  }
  await expect(panel(page).getByLabel('Commit message', { exact: true })).toHaveValue('')
  await expect(panel(page).getByText(message, { exact: true })).toBeVisible()
}
async function gitState(page: Page) {
  const root = (await savedWorkspace(page))!.rootPath
  return page.evaluate(async (rootPath) => {
    const db = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open('tylina-workspaces'); open.onsuccess = () => resolve(open.result) })
    try {
      const state = await new Promise<any>((resolve) => { const get = db.transaction('git').objectStore('git').get(rootPath); get.onsuccess = () => resolve(get.result) })
      const objects = await new Promise<any[]>((resolve) => {
        const get = db.transaction('gitObjects').objectStore('gitObjects').getAll(IDBKeyRange.bound([rootPath], [rootPath, []])); get.onsuccess = () => resolve(get.result)
      })
      return { state, objects: objects.map(({ oid, type, bytes }) => ({ oid, type, bytes: Array.from(bytes as Uint8Array) })) }
    } finally { db.close() }
  }, root)
}

test('Git stages exact source and resource bytes, preserves later input, restores commits and keyboard focus', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'Git writing.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({
    'main.typ': strToU8('\ufeffFirst draft.\r\n'), '.gitignore': strToU8('*.tmp\n'), 'secret.tmp': strToU8('Ignored working file'),
    'assets/data.bin': new Uint8Array([0, 1, 255])
  })) })
  await expect.poll(() => savedMain(page)).toBe('\ufeffFirst draft.\r\n')
  await expect(page.locator('.typst-doc')).toBeVisible()
  await openGit(page)
  await panel(page).getByRole('button', { name: 'Initialize Git', exact: true }).click()
  await expect(group(page, 'unstaged').locator('li')).toHaveCount(3)
  await panel(page).getByRole('button', { name: 'Stage all changes', exact: true }).click()
  await expect(group(page, 'staged').locator('li')).toHaveCount(3)
  await append(page, '\nContinued after staging.')
  await expect(group(page, 'unstaged').locator('li')).toHaveCount(1)
  await group(page, 'unstaged').getByRole('button', { name: 'Modified main.typ', exact: true }).click()
  const diff = page.getByRole('dialog', { name: 'Compare changes' })
  await expect(diff).toContainText('Continued after staging.')
  await page.keyboard.press('Escape')
  await expect(diff).toBeHidden()
  await expect(group(page, 'unstaged').getByRole('button', { name: 'Modified main.typ', exact: true })).toBeFocused()
  await commit(page, 'First named version')
  await expect(group(page, 'staged').locator('li')).toHaveCount(0)
  await expect(group(page, 'unstaged').locator('li')).toHaveCount(1)
  const stored = await gitState(page)
  const directory = mkdtempSync(join(tmpdir(), 'tylina-browser-objects-'))
  try {
    execFileSync('git', ['init', '-q', directory])
    for (const object of stored.objects) expect(execFileSync('git', ['-C', directory, 'hash-object', '-w', '-t', object.type, '--stdin'], { input: Buffer.from(object.bytes) }).toString().trim()).toBe(object.oid)
    execFileSync('git', ['-C', directory, 'update-ref', 'refs/heads/main', stored.state.head.commit])
    execFileSync('git', ['-C', directory, 'fsck', '--strict'])
    expect(execFileSync('git', ['-C', directory, 'show', 'main:main.typ']).toString()).toBe('\ufeffFirst draft.\r\n')
    expect(execFileSync('git', ['-C', directory, 'show', 'main:assets/data.bin'])).toEqual(Buffer.from([0, 1, 255]))
  } finally { rmSync(directory, { recursive: true, force: true }) }
  await panel(page).getByLabel('Commit message', { exact: true }).fill('Next version draft')
  await page.reload(); await openGit(page)
  await expect(panel(page).getByLabel('Commit message', { exact: true })).toHaveValue('Next version draft')
  await expect(panel(page).getByText('First named version', { exact: true })).toBeVisible()
  await expect(group(page, 'unstaged').locator('li')).toHaveCount(1)
  expect((await gitState(page)).state.head.commit).toBe(stored.state.head.commit)
  await page.screenshot({ path: '../../.benchmarks/web-git-light.png' })
  await page.setViewportSize({ width: 430, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: '../../.benchmarks/web-git-dark-narrow.png' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('GitHub pushes real Git commits, recovers a lost response and preserves local commits after remote divergence', async ({ page }) => {
  test.setTimeout(180_000)
  const remote = await gitRemote(page)
  try {
    await page.goto('/?repo=https%3A%2F%2Fgithub.com%2Ftesting%2Fwriting&ref=main&main=main.typ')
    await expect.poll(() => savedMain(page)).toBe('Remote writing.')
    await expect(page.locator('.typst-doc')).toBeVisible()
    await openGit(page)
    await append(page, '\nMy edit.')
    await expect(group(page, 'unstaged').locator('li')).toHaveCount(1)
    await panel(page).getByRole('button', { name: 'Stage all changes', exact: true }).click()
    await expect(group(page, 'staged').locator('li')).toHaveCount(1)
    await commit(page, 'Publish my edit')
    const local = (await gitState(page)).state.head.commit
    expect(remote.head()).not.toBe(local)
    await panel(page).getByRole('button', { name: 'Push', exact: true }).click()
    const account = page.getByRole('dialog', { name: 'Connect GitHub', exact: true })
    await account.getByLabel('Personal access token', { exact: true }).fill('test-only-credential')
    await account.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
    await expect(account).toBeHidden()
    remote.loseResponse()
    await panel(page).getByRole('button', { name: 'Push', exact: true }).click()
    await expect(panel(page).getByRole('alert')).toContainText('500')
    expect(remote.head()).toBe(local)
    const writes = remote.writes()
    await panel(page).getByRole('button', { name: 'Push', exact: true }).click()
    await expect(panel(page).getByRole('region', { name: 'Local commits', exact: true })).toHaveCount(0)
    expect(remote.writes()).toBe(writes)
    expect((await gitState(page)).state.remote.commit).toBe(local)
    expect(remote.git(['show', 'main:main.typ'])).toContain('My edit.')
    remote.git(['fsck', '--strict'])
    await webMenuAction(page, 'File', 'Workspace links…')
    const share = page.getByRole('dialog', { name: 'Workspace links', exact: true })
    await expect(share.locator('input').last()).toHaveValue(new RegExp(local))
    await page.keyboard.press('Escape')
    const other = remote.advance()
    await append(page, '\nStill writing locally.')
    await expect(group(page, 'unstaged').locator('li')).toHaveCount(1)
    await panel(page).getByRole('button', { name: 'Stage all changes', exact: true }).click()
    await expect(group(page, 'staged').locator('li')).toHaveCount(1)
    await commit(page, 'Keep this local commit')
    await panel(page).getByRole('button', { name: 'Push', exact: true }).click()
    await expect(panel(page).getByRole('alert')).toContainText('remote branch has new commits')
    expect(remote.head()).toBe(other)
    expect((await gitState(page)).state.commits).toHaveLength(1)
    expect(await savedMain(page)).toContain('Still writing locally.')
    await page.reload(); await openGit(page)
    await expect(panel(page).getByText('Keep this local commit', { exact: true })).toBeVisible()
    await expect(panel(page).getByRole('button', { name: 'writer · Disconnect GitHub', exact: true })).toBeVisible()
    const stored = JSON.stringify(await gitState(page)) + JSON.stringify(await savedWorkspace(page))
    expect(stored).not.toContain('test-only-credential')
    await panel(page).getByRole('button', { name: 'writer · Disconnect GitHub', exact: true }).click()
    await expect(panel(page).getByRole('button', { name: 'Connect GitHub', exact: true })).toBeVisible()
    await page.screenshot({ path: '../../.benchmarks/web-git-remote.png' })
  } finally { remote.dispose() }
})
