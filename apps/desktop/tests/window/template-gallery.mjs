import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-template-window-'))
const main = join(temporary, 'main.typ')
const source = 'A desktop document to preserve.'
await writeFile(main, source)
let app
try {
  app = await electron.launch({ executablePath: electronPath,
    args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  await app.evaluate(({ Menu }) => {
    const visit = (items) => {
      for (const item of items) {
        if (/^(Open Template Gallery|打开模板库)/u.test(item.label)) { item.click(); return true }
        if (item.submenu && visit(item.submenu.items)) return true
      }
      return false
    }
    if (!visit(Menu.getApplicationMenu().items)) throw new Error('Template menu missing')
  })
  const dialog = page.locator('.templateGalleryOverlay[role="dialog"]')
  await expect(dialog.locator('[data-template-search]')).toBeFocused()
  await dialog.locator('[data-template-search]').fill('Monochrome')
  await dialog.locator('.templateGalleryCard').filter({ has: page.locator(
    '[data-template-card-favorite="tylina:slides/plain/monochrome@4.0"]') })
    .locator('.templateGalleryCardMain').click()
  await page.screenshot({ path: join(root, '.benchmarks/electron-template-gallery.png') })
  await dialog.locator('[data-template-action="draft"]').click()
  try { await expect(dialog).toBeHidden({ timeout: 30_000 }) }
  catch (error) {
    console.error(await dialog.locator('[role="alert"]').allTextContents())
    await page.screenshot({ path: join(root, '.benchmarks/electron-template-error.png') })
    throw error
  }
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  expect(await readFile(main, 'utf8')).toBe(source)
  const chrome = page.locator('.documentChromeSurface')
  const bounds = await chrome.boundingBox()
  await page.mouse.move(bounds.x + bounds.width - 20, bounds.y + 20)
  await expect(chrome).toHaveAttribute('data-titlebar-revealed', 'true')
  await page.locator('.slidesModeButton').click()
  await expect(page.getByTestId('document-preview')).toHaveAttribute('data-slides-mode', 'true')
  await page.screenshot({ path: join(root, '.benchmarks/electron-template-slides.png') })
  console.log('PASS: native template menu, search focus, bundled Slides draft, original file and Slides mode')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
