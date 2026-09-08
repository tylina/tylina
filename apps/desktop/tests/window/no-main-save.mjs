import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await realpath(await mkdtemp(join(tmpdir(), 'tylina-no-main-save-')))
const project = join(temporary, 'project'), main = join(project, 'main.typ')
await mkdir(project)
await writeFile(main, 'Original text')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let app
const launch = () => electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main], env })
const menu = (label) => app.evaluate(({ Menu }, label) => {
  const visit = (menu) => {
    for (const item of menu.items) {
      if (item.label === label) { item.click(); return true }
      if (item.submenu && visit(item.submenu)) return true
    }
    return false
  }
  if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
}, label)
try {
  app = await launch()
  const page = await app.firstWindow(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  // Only the native picker is automated; the real folder open, canonical editor and disk writer are used.
  await app.evaluate(({ dialog }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
  }, project)
  await menu('Open Folder…')
  const sidebar = page.getByTestId('workspace-sidebar')
  if (!await sidebar.isVisible()) await menu('Sidebar')
  const entry = sidebar.locator('[data-workspace-file-path]').filter({ hasText: 'main.typ' }).first()
  await expect(entry).toBeVisible()
  const toggleMain = async () => {
    await entry.click({ button: 'right' })
    await page.getByRole('menuitemcheckbox', { name: 'Main file', exact: true }).click()
  }
  if (await entry.getAttribute('data-main') !== 'true') await toggleMain()
  await expect(entry).toHaveAttribute('data-main', 'true')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await menu('Split View')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 160, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type(' kept without main')
  assert.equal(await readFile(main, 'utf8'), 'Original text', 'The edit must still be pending when main is cleared')
  await toggleMain()
  await expect(entry).toHaveAttribute('data-main', 'false')
  await expect.poll(() => readFile(main, 'utf8'), { timeout: 10_000 }).toBe('Original text kept without main')
  await page.screenshot({ path: join(root, '.benchmarks/electron-no-main-save.png') })
  await toggleMain()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  if (!await page.getByTestId('monaco-source-editor').isVisible()) await menu('Split View')
  await expect(page.getByTestId('monaco-source-editor')).toContainText('kept without main')
  assert.deepEqual(errors, [])
  console.log('PASS: real Electron folder editing, pending save after clearing main, exact disk contents and main re-selection')
} catch (error) {
  if (app) await (await app.firstWindow()).screenshot({ path: join(root, '.benchmarks/electron-no-main-save-failure.png') }).catch(() => {})
  throw error
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
