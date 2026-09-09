import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exercisePreambleTyping } from '../browser/fixtures/preamble-typing.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-preamble-typing-')))
const file = join(directory, 'main.typ')
await writeFile(file, 'Body.')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release',
    process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
const screenshots = join(root, '.benchmarks/electron-preamble-typing')
await mkdir(screenshots, { recursive: true })
let app
try {
  app = await _electron.launch({ executablePath: require('electron'),
    args: [join(root, 'apps/desktop'), file], env, timeout: 60_000 })
  const page = await app.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  const toggle = () => app.evaluate(({ Menu, BrowserWindow }) => {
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
  await toggle()
  const preamble = page.getByTestId('document-preamble-area')
  await expect(preamble.getByRole('textbox', { name: 'Editor content', exact: true })).toBeFocused()
  const prefix = await exercisePreambleTyping(page, preamble)
  assert.equal(await readFile(file, 'utf8'), 'Body.')
  await page.screenshot({ path: join(screenshots, 'typing.png') })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await toggle()
  await expect(preamble).toHaveCount(0)
  await expect.poll(() => readFile(file, 'utf8')).toBe(`${prefix}\nBody.`)
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(file, 'utf8')).toBe('Body.')
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => readFile(file, 'utf8')).toBe(`${prefix}\nBody.`)
  await toggle()
  await expect(preamble.getByRole('textbox', { name: 'Editor content', exact: true })).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('#let =')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'failed')
  await toggle()
  await expect(preamble).toHaveCount(0)
  assert.equal(await readFile(file, 'utf8'), `${prefix}\nBody.`)
  await page.screenshot({ path: join(screenshots, 'finished.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: Electron Preamble typing, burst input, IME, deletion, local history, finish, canonical Undo/Redo and invalid-draft recovery')
} catch (error) {
  if (app) await (await app.firstWindow()).screenshot({ path: join(screenshots, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await app?.close()
  await rm(directory, { recursive: true, force: true })
}
