import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { savedMain } from './helpers'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/agent-workspace.ts', import.meta.url))}`
const read = (page: Page) => page.evaluate(async (path) => (await import(path)).read(), fixture)
async function open(page: Page) {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.route('**/src/main.ts', (route) => route.fulfill({ contentType: 'text/javascript', body: `import { mount } from ${JSON.stringify(fixture)}; await mount()` }))
  await page.goto('/')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.getByRole('button', { name: 'Split', exact: true }).click()
}
async function replace(page: Page, text: string) {
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.insertText(text)
}

test('Agent writes reconcile into the actual editor, preserve exact UTF-8 bytes and participate in Undo and History', async ({ page }) => {
  await open(page)
  await replace(page, 'Current text typed by the user.')
  const before = await read(page)
  expect(before.text).toBe('Current text typed by the user.')
  const changed = '\ufeff= Agent change\r\n\r\n真实编辑。\r\n'
  await page.evaluate(async ({ path, hash, text }) => (await import(path)).write(text, hash), { path: fixture, hash: before.sha256, text: changed })
  expect((await read(page)).text).toBe(changed)
  await expect(page.getByTestId('monaco-source-editor')).toContainText('Agent change')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  // A same-bytes write must finish even when React does not publish another source revision.
  const current = await read(page)
  await page.evaluate(async ({ path, hash, text }) => (await import(path)).write(text, hash), { path: fixture, hash: current.sha256, text: changed })
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => savedMain(page)).toBe(before.text)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => savedMain(page)).toBe(changed)
  await page.getByRole('button', { name: 'Version History', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Version History', exact: true }).locator('.workspaceHistoryVersions > button')).not.toHaveCount(0)
  await page.keyboard.press('Escape')
  await replace(page, 'Editing continues after Agent changes and Undo.')
  await expect.poll(() => savedMain(page)).toBe('Editing continues after Agent changes and Undo.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

test('stale Agent edits and typing while storage is pending cannot overwrite current source', async ({ page }) => {
  await open(page)
  await replace(page, 'Version read by the Agent.')
  const before = await read(page)
  await replace(page, 'Newer user input.')
  const stale = await page.evaluate(async ({ path, hash }) => {
    try { await (await import(path)).write('Stale overwrite', hash); return '' } catch (error) { return String(error) }
  }, { path: fixture, hash: before.sha256 })
  expect(stale).toContain('changed after the Agent read')
  expect((await read(page)).text).toBe('Newer user input.')
  const latest = await read(page)
  await page.evaluate(async ({ path, hash }) => (await import(path)).beginHeldWrite('Racing overwrite', hash), { path: fixture, hash: latest.sha256 })
  await expect.poll(() => page.evaluate(async (path) => (await import(path)).isHeld(), fixture)).toBe(true)
  await replace(page, 'Typing while the Agent save is waiting.')
  expect((await read(page)).text).toBe('Typing while the Agent save is waiting.')
  const result = await page.evaluate(async (path) => (await import(path)).finishHeldWrite(), fixture)
  expect(result).toMatchObject({ ok: false, error: expect.stringContaining('changed while the Agent prepared') })
  await expect.poll(() => savedMain(page)).toBe('Typing while the Agent save is waiting.')
})

test('Agent multi-file transactions preserve resource bytes and deleting main enters a browsable workspace', async ({ page }) => {
  await open(page)
  const resource = [0, 255, 128, 42]
  await page.evaluate(async ({ path, resource }) => (await import(path)).apply([
    { file: '中文 #%/chapter.typ', expectedSha256: null, bytes: [...new TextEncoder().encode('A new chapter.')] },
    { file: '中文 #%/data.bin', expectedSha256: null, bytes: resource }
  ]), { path: fixture, resource })
  const binary = await page.evaluate(async (path) => (await import(path)).read('中文 #%/data.bin'), fixture)
  expect(binary.bytes).toEqual(resource); expect(binary.text).toBeNull()
  const before = await read(page)
  await page.evaluate(async ({ path, hash }) => (await import(path)).apply([{ file: 'main.typ', expectedSha256: hash, bytes: null }]), { path: fixture, hash: before.sha256 })
  const snapshot = await page.evaluate(async (path) => (await import(path)).snapshot(), fixture)
  expect(snapshot.mainFilePath).toBeNull()
  expect(Object.keys(snapshot.files).some((path) => path.endsWith('chapter.typ'))).toBe(true)
  expect(Object.keys(snapshot.files).some((path) => path.endsWith('/main.typ'))).toBe(false)
})
