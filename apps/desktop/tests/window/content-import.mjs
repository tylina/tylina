import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-content-import-window-'))
const main = join(temporary, 'Import.typ')
const source = 'Original document.'
await writeFile(main, source)
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') } })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const menu = (label) => app.evaluate(({ Menu }, label) => {
    const visit = (menu) => {
      for (const item of menu.items) {
        if (item.label === label) { item.click(); return true }
        if (item.submenu && visit(item.submenu)) return true
      }
    }
    if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
  }, label)
  await app.evaluate(({ clipboard }) => clipboard.write({ text: 'Native clipboard', html: '<p><strong>Native clipboard</strong></p>' }))
  await menu('Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const input = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(input).toBeFocused()
  const toolbar = await dialog.locator('.contentImportSourceToolbar').boundingBox()
  const pane = await dialog.locator('.contentImportSourcePane').boundingBox()
  const inputBounds = await input.boundingBox()
  expect(inputBounds.y).toBeCloseTo(toolbar.y + toolbar.height, 0)
  expect(inputBounds.height).toBeGreaterThan(pane.height * 0.8)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V')
  await expect(dialog.locator('.contentImportSourceTabButton')).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled({ timeout: 30_000 }).catch(async (error) => {
    console.error(await dialog.innerText())
    await page.screenshot({ path: join(root, '.benchmarks/electron-content-import-error.png') })
    throw error
  })
  await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
  await page.screenshot({ path: join(root, '.benchmarks/electron-content-import-dialog.png') })
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect.poll(() => readFile(main, 'utf8')).toContain('Native clipboard')
  const inserted = await readFile(main, 'utf8')
  expect(inserted).toContain(source)
  await menu('Undo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(source)
  await menu('Redo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(inserted)
  await page.screenshot({ path: join(root, '.benchmarks/electron-content-import.png') })
  console.log('PASS: native clipboard representations, actual import compilation, focus, canonical insertion, autosave and Undo/Redo')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
