import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// SIGSTOP deliberately recreates a silent, unresponsive native engine on Unix.
if (process.platform === 'win32') throw new Error('This fault injection requires SIGSTOP')
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-engine-cancel-')))
const path = join(directory, 'Cancel.typ')
await writeFile(path, '= Engine cancellation\n\nOriginal content.')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
let stopped = []
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await application.firstWindow()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect.poll(async () => {
    try { return JSON.parse(await readFile(join(directory, 'app-data/v1/settings.json'), 'utf8')).currentWorkspace?.entry?.rootPath }
    catch { return null }
  }).toBe(path)
  await page.evaluate(() => localStorage.setItem('tylina.locale', 'en'))
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await application.evaluate(({ Menu, BrowserWindow }) => {
    const flatten = (items) => items.flatMap((item) => [item, ...(item.submenu ? flatten(item.submenu.items) : [])])
    const item = flatten(Menu.getApplicationMenu().items).find((item) => item.label === 'Split View')
    if (!item) throw new Error('Split menu item missing')
    item.click(item, BrowserWindow.getFocusedWindow(), {})
  })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('Original content.')
  const pids = execFileSync('pgrep', ['-P', String(application.process().pid)], { encoding: 'utf8' }).trim().split('\n').map(Number)
  stopped = pids.filter((pid) => execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' }).includes('tylina-tinymist'))
  for (const pid of stopped) process.kill(pid, 'SIGSTOP')
  assert.ok(stopped.length, 'No real sidecar was running')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nSaved before cancellation.')
  const notice = page.getByTestId('engine-operation').first()
  await expect(notice).toBeVisible({ timeout: 2_000 })
  await page.screenshot({ path: join(root, '.benchmarks/electron-engine-cancellation.png') })
  await notice.getByRole('button', { name: 'Cancel engine task (keep edits)' }).click()
  await expect(notice).toHaveCount(0, { timeout: 1_000 })
  await expect(page.getByTestId('compile-notice')).toHaveCount(0)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s')
  await expect.poll(() => readFile(path, 'utf8')).toContain('Saved before cancellation.')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nAfter cancellation.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 10_000 })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s')
  await expect.poll(() => readFile(path, 'utf8')).toContain('After cancellation.')
  console.log('PASS: real native engine cancellation preserves edits and restarts on next edit')
} finally {
  for (const pid of stopped) { try { process.kill(pid, 'SIGCONT') } catch {} }
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
