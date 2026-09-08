import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stopChildProcess } from '../../../../benchmarks/electron/process-lifecycle.mjs'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-resource-history-')))
const path = join(directory, 'main.typ')
await writeFile(path, '= Resource history\n\n')
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let app
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop'), path], env, timeout: 60_000 })
  const page = await app.firstWindow(), errors = []
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => errors.push(error.message))
  const ready = () => expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await ready()
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('tylina.display.split-view').click())
  const source = page.getByTestId('monaco-source-editor')
  await expect(source).toContainText('Resource history')
  await source.click({ position: { x: 180, y: 12 } })
  await page.keyboard.press('ControlOrMeta+End')
  // Feed image bytes through the real paste handler without replacing the user's system clipboard.
  await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 40; canvas.height = 20
    const context = canvas.getContext('2d'); context.fillStyle = '#128c96'; context.fillRect(0, 0, 40, 20)
    const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (character) => character.charCodeAt(0))
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], 'resource.png', { type: 'image/png' }))
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 20_000 }).toContain('#image(')
  const withImage = await readFile(path, 'utf8')
  const assets = await readdir(join(directory, 'assets'))
  assert.equal(assets.length, 1)
  const imagePath = join(directory, 'assets', assets[0]), originalBytes = await readFile(imagePath)
  await ready()
  const save = () => app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu().items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((item) => item.accelerator === 'CmdOrCtrl+S')
    if (!item?.enabled) throw new Error('Native Save is unavailable')
    item.click()
  })
  const undo = async (redo = false) => {
    await source.click({ position: { x: 180, y: 12 } })
    await page.keyboard.press(redo ? 'ControlOrMeta+Shift+Z' : 'ControlOrMeta+Z')
    await save()
  }
  await undo()
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 15_000 }).toBe('= Resource history\n\n')
  await expect.poll(() => readFile(imagePath).then(() => false, (error) => error.code === 'ENOENT')).toBe(true)
  await undo(true)
  await expect.poll(() => readFile(path, 'utf8')).toBe(withImage)
  await expect.poll(() => readFile(imagePath).catch(() => null)).toEqual(originalBytes)
  await ready()
  // The native watcher observes removal of an enrolled image and its reference as an external edit.
  const external = '= External version\n\nThe image was removed.\n'
  await unlink(imagePath); await writeFile(path, external)
  await expect.poll(() => source.innerText(), { timeout: 20_000 }).toContain('External')
  await ready()
  await undo()
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 15_000 }).toBe(withImage)
  await expect.poll(() => readFile(imagePath).catch(() => null), { timeout: 15_000 }).toEqual(originalBytes)
  await ready()
  await undo(true)
  await expect.poll(() => readFile(path, 'utf8'), { timeout: 15_000 }).toBe(external)
  await expect.poll(() => readFile(imagePath).then(() => false, (error) => error.code === 'ENOENT'), { timeout: 15_000 }).toBe(true)
  await ready()
  await expect(page.locator('.workspaceSaveNotice')).toHaveCount(0)
  await page.screenshot({ path: join(root, '.benchmarks/electron-resource-history.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: real Electron paste, external resource removal, atomic source/resource Undo and Redo, exact disk bytes and real compilation')
} finally {
  if (app) {
    void app.close().catch(() => undefined)
    await stopChildProcess(app.process())
  }
  await rm(directory, { recursive: true, force: true })
}
