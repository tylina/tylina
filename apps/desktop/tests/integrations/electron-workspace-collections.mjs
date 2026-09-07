import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-collections-')))
const path = join(directory, 'Research.typ'), original = '= Research\n\nNative workspace groups preserve source.'
await writeFile(path, original)
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: process.env.TYLINA_TINYMIST_SIDECAR || join(root, 'target/release',
    process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
const savedPath = async () => {
  try { return JSON.parse(await readFile(join(directory, 'app-data/v1/settings.json'), 'utf8')).currentWorkspace?.entry?.rootPath }
  catch { return null }
}
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await application.firstWindow()
  page.setDefaultTimeout(15_000)
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await expect.poll(savedPath).toBe(path)
  await page.evaluate(() => localStorage.setItem('tylina.locale', 'en'))
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  const sidebar = page.getByTestId('workspace-sidebar')
  if (!await sidebar.isVisible()) {
    await application.evaluate(({ Menu, BrowserWindow }) => {
      const find = (items) => items.flatMap((item) => [item, ...(item.submenu ? find(item.submenu.items) : [])])
      const item = find(Menu.getApplicationMenu().items).find((item) => item.label === 'Sidebar')
      if (!item) throw new Error('Sidebar menu item was not found')
      item.click(item, BrowserWindow.getFocusedWindow(), {})
    })
  }
  if (!await sidebar.locator('.workspaceRecentList').isVisible()) await sidebar.locator('[data-sidebar-view-toggle]').click()
  await sidebar.locator('[data-workspace-action="new-draft"]').click()
  await page.getByRole('menuitem', { name: 'New Group', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'New Group', exact: true })
  await expect(create.getByRole('textbox')).toBeFocused()
  await create.getByRole('textbox').fill('Writing')
  await page.keyboard.press('Enter')
  await expect(create).not.toBeVisible()
  await expect(sidebar.locator('[data-workspace-action="new-draft"]')).toBeFocused()
  const row = sidebar.locator('.workspaceRecentItem').filter({ hasText: 'Research.typ' })
  await row.locator('[data-workspace-action="recent-actions"]').click()
  await page.getByRole('menuitem', { name: 'Move to Group', exact: true }).click()
  await page.getByRole('dialog', { name: 'Move to Group', exact: true }).getByRole('button', { name: 'Move to Writing', exact: true }).click()
  const group = sidebar.getByRole('region', { name: 'Writing', exact: true })
  await expect(group.locator('.workspaceRecentItem')).toHaveCount(1)
  await group.locator('[data-workspace-action="recent-actions"]').click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const rename = page.getByRole('dialog', { name: 'Rename File', exact: true })
  await rename.getByRole('textbox').fill('Article.typ')
  await page.keyboard.press('Enter')
  await expect(group.locator('.workspaceRecentItem')).toContainText('Article.typ')
  await expect.poll(savedPath).toBe(join(directory, 'Article.typ'))
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect(group.locator('.workspaceRecentItem')).toHaveCount(1)
  await page.screenshot({ path: join(root, '.benchmarks/electron-workspace-collections.png') })
  assert.equal(await readFile(join(directory, 'Article.typ'), 'utf8'), original)
  await expect(group.locator('.workspaceCollectionToggle small')).toHaveCount(0)
  await group.getByRole('button', { name: 'Group actions: Writing', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Remove Group', exact: true }).click()
  const remove = page.getByRole('dialog', { name: 'Remove Group', exact: true })
  await expect(remove.getByRole('checkbox')).not.toBeChecked()
  await remove.getByRole('checkbox').check()
  await expect(remove.getByRole('button', { name: 'Delete Group and Contents', exact: true })).toBeVisible()
  await remove.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(await readFile(join(directory, 'Article.typ'), 'utf8'), original)
  await group.getByRole('button', { name: 'Group actions: Writing', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Remove Group', exact: true }).click()
  await remove.getByRole('button', { name: 'Remove Group', exact: true }).click()
  await expect(group).toHaveCount(0)
  assert.equal(await readFile(join(directory, 'Article.typ'), 'utf8'), original)
  console.log('PASS Electron: grouping, rename, reload, opt-in deletion, cancellation and removal preserve native source')
} catch (error) {
  await (await application?.firstWindow())?.screenshot({ path: join(root, '.benchmarks/electron-workspace-collections-failure.png') }).catch(() => undefined)
  throw error
} finally { await application?.close(); await rm(directory, { recursive: true, force: true }) }
