import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform === 'win32') throw new Error('This filesystem-permission regression requires a POSIX host')
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-help-window-'))
const project = join(temporary, 'project'), main = join(project, 'main.typ'), recovered = join(project, 'Recovered.typ')
await mkdir(project); await writeFile(main, 'Original document.')
let app, page
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') } })
  page = await app.firstWindow()
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  // Only the operating-system picker is controlled; all permission checks and writes are real.
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true, filePath: undefined }) })
  await page.evaluate(() => {
    window.tylina.helpDocuments.onOpen(() => { window.helpReceived = (window.helpReceived ?? 0) + 1 })
    return window.tylina.editorSettings.updateLocale('en')
  })
  const menu = (label) => app.evaluate(({ Menu }, label) => {
    const visit = (menu) => { for (const item of menu.items) {
      if (item.label === label) { item.click(); return true }
      if (item.submenu && visit(item.submenu)) return true
    } }
    if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
  }, label)
  await menu('Split View')
  const source = page.getByTestId('monaco-source-editor')
  await chmod(project, 0o500)
  await source.click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nUNSAVED_HELP_GUARD')
  await expect(page.locator('.workspaceSaveNotice')).toContainText('This location is read-only.')
  expect(await readFile(main, 'utf8')).toBe('Original document.')
  await menu('Quick Start')
  await expect.poll(() => page.evaluate(() => window.helpReceived)).toBe(1)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await expect(source).toContainText('UNSAVED_HELP_GUARD')
  await expect(page.locator('.workspaceSaveNotice')).toContainText('This location is read-only.')
  await chmod(project, 0o700)
  await app.evaluate(({ dialog }, destination) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination })
  }, recovered)
  await menu('Save')
  await expect.poll(() => readFile(recovered, 'utf8').catch(() => '')).toBe('Original document.\n\nUNSAVED_HELP_GUARD')
  await expect(page.locator('.workspaceSaveNotice')).toBeHidden()
  const preview = await page.locator('.typst-doc').first().innerHTML()
  await menu('Quick Start')
  await expect.poll(() => page.evaluate(() => window.helpReceived)).toBe(2)
  await expect.poll(() => page.locator('.typst-doc').first().innerHTML()).not.toBe(preview)
  if (!await source.isVisible()) await menu('Split View')
  await expect(source).toContainText('= Quick Start')
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  await expect.poll(() => page.locator('.documentSurface').evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
  await menu('Typst Reference')
  await expect.poll(() => page.evaluate(() => window.helpReceived)).toBe(3)
  await expect(source).toContainText('= Typst Reference')
  await expect.poll(() => page.locator('.documentSurface').evaluate((node) => node.scrollTop)).toBe(0)
  expect(await readFile(recovered, 'utf8')).toBe('Original document.\n\nUNSAVED_HELP_GUARD')
  expect(await readFile(main, 'utf8')).toBe('Original document.')
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.setMinimumSize(320, 320)
    window.setSize(720, 840)
  })
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(720)
  await expect.poll(async () => (await page.locator('.documentSurface').boundingBox())?.height ?? 0).toBeGreaterThan(100)
  await expect(page.locator('.typst-doc').first()).toBeInViewport()
  await expect.poll(async () => {
    const sourceBounds = await source.boundingBox(), documentBounds = await page.locator('.documentSurface').boundingBox()
    return sourceBounds.y + sourceBounds.height - documentBounds.y
  }).toBeLessThanOrEqual(1)
  await page.screenshot({ path: join(root, '.benchmarks/electron-help.png') })
  console.log('PASS: native Help preserves unsaved source after a real filesystem failure, supports Save As and switches shared guides through real compilation')
} catch (error) {
  await page?.screenshot({ path: join(root, '.benchmarks/electron-help-failure.png') }).catch(() => undefined)
  throw error
} finally {
  await chmod(project, 0o700)
  // A failed-save fixture intentionally prevents ordinary window close.
  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy())).catch(() => undefined)
  await app?.close().catch(() => undefined)
  await rm(temporary, { recursive: true, force: true })
}
