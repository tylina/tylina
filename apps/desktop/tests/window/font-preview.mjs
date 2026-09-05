import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-font-window-'))
const main = join(temporary, 'main.typ')
const source = 'A real desktop font preview. 中文。'
await writeFile(main, source)
let app
try {
  app = await electron.launch({
    timeout: 30_000,
    executablePath: electronPath,
    args: [join(root, 'apps/desktop/out/main/index.js'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(30_000)
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await app.evaluate(({ Menu }) => {
    const visit = (items) => {
      for (const item of items) {
        if (/^(Fonts|字体)/u.test(item.label)) { item.click(); return true }
        if (item.submenu && visit(item.submenu.items)) return true
      }
      return false
    }
    if (!visit(Menu.getApplicationMenu().items)) throw new Error('Fonts menu missing')
  })
  const dialog = page.locator('.fontBrowser[role="dialog"]')
  await dialog.locator('.fontBrowserList button').filter({ hasText: 'Libertinus Serif' }).click()
  await dialog.locator('.fontBrowserSample input').fill('Typeset, not simulated. 0123')
  const preview = dialog.locator('.fontBrowserSample img')
  await expect.poll(() => preview.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true)
  expect(await readFile(main, 'utf8')).toBe(source)
  await page.screenshot({ path: join(root, '.benchmarks/electron-fonts.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  console.log('PASS: native menu, real compiled font preview, unchanged source, Escape')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
