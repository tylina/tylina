import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-preamble-focus-')))
const path = join(directory, 'main.typ')
await writeFile(path, 'Body.')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: process.env.TYLINA_TINYMIST_SIDECAR || join(root, 'target/release',
    process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
try {
  application = await _electron.launch({ executablePath: require('electron'),
    args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await application.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  for (let index = 0; index < 12; index++) {
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await application.evaluate(({ Menu, BrowserWindow }) => {
      const find = (items) => {
        for (const item of items) {
          if (item.accelerator === 'CmdOrCtrl+P') return item
          const child = item.submenu && find(item.submenu.items)
          if (child) return child
        }
      }
      const item = find(Menu.getApplicationMenu().items)
      if (!item) throw new Error('Preamble menu entry is unavailable')
      item.click(item, BrowserWindow.getFocusedWindow(), {})
    })
    const preamble = page.getByTestId('document-preamble-area')
    await expect(preamble.getByRole('textbox', { name: 'Editor content', exact: true })).toBeFocused()
    const exitKey = index === 0 ? 'ArrowDown' : index % 2 ? 'ArrowRight' : 'Escape'
    await page.keyboard.press(exitKey)
    if (index === 0) {
      await expect(preamble).toHaveCount(0)
      await expect(page.getByTestId('document-input-bridge')).toBeFocused()
      const caret = page.locator('[data-testid="source-caret"][data-primary="true"]')
      await expect(caret).toHaveCount(1)
      await expect(caret).toHaveAttribute('data-mapping-pending', 'false')
    }
    await page.keyboard.insertText(`Return ${index}. 中文 😀 `)
    await expect.poll(() => readFile(path, 'utf8')).toContain(`Return ${index}. 中文 😀 `)
    await expect(preamble).toHaveCount(0)
  }
  await page.screenshot({ path: join(root, '.benchmarks/electron-preamble-focus.png') })
  assert.deepEqual(errors, [])
  console.log('PASS Electron: real native menu, automatic Preamble focus, 12 exits, immediate Unicode input and durable source')
} finally {
  await application?.close()
  await rm(directory, { recursive: true, force: true })
}
