import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-format-window-'))
const main = join(temporary, 'Format.typ')
const source = '#let title="Document"\r\n#text(size:12pt)[Hello]\r\n\r\n#title'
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
    const visit = (menu) => {
      for (const item of menu.items) {
        if (item.label === label) { item.click(); return true }
        if (item.submenu && visit(item.submenu)) return true
      }
    }
    if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
  }, label)
  await menu('Format Document')
  await expect.poll(() => readFile(main, 'utf8')).toContain('#let title = "Document"')
  const formatted = await readFile(main, 'utf8')
  expect(formatted).toContain('size: 12pt')
  expect(formatted).toContain('\r\n')
  expect(formatted.replaceAll('\r\n', '')).not.toContain('\n')
  await menu('Undo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(source)
  await menu('Redo')
  await expect.poll(() => readFile(main, 'utf8')).toBe(formatted)
  await page.screenshot({ path: join(root, '.benchmarks/electron-formatting.png') })
  console.log('PASS: Document formatting through native Tinymist, CRLF source, undo/redo and autosave')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
