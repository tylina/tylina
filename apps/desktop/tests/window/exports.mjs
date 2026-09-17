import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-export-window-'))
const main = join(temporary, 'Chapter 1.1.typ')
const source = '#set page(width: 100mm, height: 80mm)\n= First\n#pagebreak()\n= Second'
await writeFile(main, source)
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  await expect.poll(() => app.evaluate(({ Menu }) => {
    const visit = (menu) => menu.items.some((item) =>
      item.label === 'Export as PPTX' || Boolean(item.submenu && visit(item.submenu)))
    return visit(Menu.getApplicationMenu())
  })).toBe(true)
  await app.evaluate(({ Menu }) => {
    const visit = (menu) => {
      for (const item of menu.items) {
        if (item.label === 'Export Tool…') { item.click(); return true }
        if (item.submenu && visit(item.submenu)) return true
      }
    }
    if (!visit(Menu.getApplicationMenu())) throw new Error('Native Export menu is unavailable')
  })
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true })
  await expect(dialog.locator('[data-export-preview-page]')).toHaveCount(2, { timeout: 60_000 })
  await expect(dialog.locator('[data-export-action="destination"]')).toBeVisible()
  await dialog.locator('[data-export-format="svg"]').click()
  await dialog.locator('.exportRevealToggle input').uncheck()
  await dialog.locator('[data-export-action="run"]').click()
  await expect.poll(async () => {
    try { return (await readFile(join(temporary, 'Chapter 1.1-2.svg'), 'utf8')).includes('<svg') }
    catch { return false }
  }).toBe(true)
  await page.screenshot({ path: join(root, '.benchmarks/electron-export.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(await readFile(main, 'utf8')).toBe(source)
  console.log('PASS: native quick PPTX and Export Tool, real preview, separate files and unchanged source')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
