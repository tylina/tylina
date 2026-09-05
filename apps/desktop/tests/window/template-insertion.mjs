import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-template-insert-'))
const main = join(temporary, 'main.typ')
const source = 'A desktop document to preserve.\r\n'
await writeFile(main, source)
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const menu = (label) => app.evaluate(({ Menu }, label) => {
    const visit = (items) => {
      for (const item of items) {
        if (item.label.startsWith(label)) { item.click(); return true }
        if (item.submenu && visit(item.submenu.items)) return true
      }
    }
    if (!visit(Menu.getApplicationMenu().items)) throw new Error(`Native menu unavailable: ${label}`)
  }, label)
  await menu('Open Template Gallery')
  const dialog = page.getByRole('dialog', { name: 'Templates', exact: true })
  await dialog.getByPlaceholder('Search templates').fill('Monochrome')
  await dialog.locator('.templateGalleryCard').filter({ has: page.locator(
    '[data-template-card-favorite="tylina:slides/plain/monochrome@4.0"]') }).locator('.templateGalleryCardMain').click()
  await dialog.getByRole('button', { name: 'Insert into document', exact: true }).click()
  try { await expect(dialog).toBeHidden({ timeout: 60_000 }) }
  catch (error) { console.error(await dialog.getByRole('alert').allTextContents()); throw error }
  await expect.poll(() => readFile(main, 'utf8')).toContain('#include "/templates/')
  const inserted = await readFile(main, 'utf8')
  expect(inserted).toContain(source)
  expect(inserted.replaceAll('\r\n', '')).not.toContain('\n')
  await expect.poll(() => page.locator('.typstPage[data-page-index]').count()).toBeGreaterThan(1)
  await expect.poll(async () => (await readdir(join(temporary, 'templates'), { recursive: true })).includes('Monochrome/template.typ')).toBe(true)
  await menu('Undo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(source)
  await expect.poll(async () => readFile(join(temporary, 'templates/Monochrome/template.typ')).then(() => true, () => false)).toBe(false)
  await menu('Redo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(inserted)
  await expect.poll(() => page.locator('.typstPage[data-page-index]').count()).toBeGreaterThan(1)
  await page.screenshot({ path: join(root, '.benchmarks/electron-template-insert.png') })
  console.log('PASS: native template insertion, CRLF, complete directory autosave, undo and redo')
} catch (error) {
  console.error(error)
  throw error
} finally {
  if (app) await Promise.race([app.close(), new Promise((resolve) => setTimeout(() => {
    app.process().kill('SIGKILL'); resolve()
  }, 10_000).unref())])
  await rm(temporary, { recursive: true, force: true })
}
