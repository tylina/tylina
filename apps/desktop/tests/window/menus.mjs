import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-menu-window-'))
const main = join(temporary, 'main.typ')
await writeFile(main, 'Alpha Beta')
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const menu = async (label) => app.evaluate(({ Menu }, label) => {
    const visit = (menu) => {
      for (const item of menu.items) {
        if (item.label === label) { item.click(); return true }
        if (item.submenu && visit(item.submenu)) return true
      }
    }
    if (!visit(Menu.getApplicationMenu())) throw new Error(`Native menu unavailable: ${label}`)
  }, label)
  await menu('Split View')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
  await menu('Strong Emphasis')
  await expect.poll(() => readFile(main, 'utf8')).toBe('*Alpha* Beta')
  await menu('Undo')
  await expect.poll(() => readFile(main, 'utf8')).toBe('Alpha Beta')
  await menu('Redo')
  await expect.poll(() => readFile(main, 'utf8')).toBe('*Alpha* Beta')
  await page.screenshot({ path: join(root, '.benchmarks/electron-menus.png') })
  console.log('PASS: native menu, real Tinymist format, Source selection, shared undo/redo and autosave')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
