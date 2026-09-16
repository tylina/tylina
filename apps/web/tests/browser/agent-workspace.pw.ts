import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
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

test('Agent mixed line endings are admitted as canonical source and return the stored version', async ({ page }) => {
  await open(page)
  await replace(page, 'Before the Agent edit.')
  const before = await read(page)
  const mixed = '\ufeff= Mixed endings\r\n\n中文 source.\rMore text.\n'
  const canonical = '\ufeff= Mixed endings\r\n\r\n中文 source.\r\nMore text.\r\n'
  const receipt = await page.evaluate(async ({ path, version, text }) => (await import(path)).write(text, version),
    { path: fixture, version: before.version, text: mixed })
  const after = await read(page)
  expect(after.text).toBe(canonical)
  expect(after.bytes).toEqual([...Buffer.from(canonical)])
  expect(receipt).toEqual({ files: [{ file: 'main.typ', version: createHash('sha256').update(canonical).digest('hex'),
    lineEndingsNormalized: true }] })
  await expect.poll(() => savedMain(page)).toBe(canonical)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => savedMain(page)).toBe(before.text)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => savedMain(page)).toBe(canonical)
  const repeated = await page.evaluate(async ({ path, version, text }) => (await import(path)).write(text, version),
    { path: fixture, version: after.version, text: mixed })
  expect(repeated).toEqual(receipt)
  const stale = await page.evaluate(async ({ path, version, text }) => {
    try { await (await import(path)).write(text, version); return '' } catch (error) { return String(error) }
  }, { path: fixture, version: before.version, text: mixed })
  expect(stale).toContain('changed after the Agent read')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => savedMain(page)).toBe(before.text)
})

test('Agent file creation normalizes editable text while preserving binary resource bytes in the same transaction', async ({ page }) => {
  await open(page)
  const resource = [...Buffer.from('Image bytes\r\nkeep\ntheir\ridentity.')]
  const mixed = '\ufeff= Chapter\n\rText.\n'
  const canonical = '\ufeff= Chapter\n\nText.\n'
  const receipt = await page.evaluate(async ({ path, mixed, resource }) => (await import(path)).apply([
    { file: 'chapter.typ', expectedVersion: null, bytes: [...new TextEncoder().encode(mixed)] },
    { file: 'bytes.png', expectedVersion: null, bytes: resource }
  ]), { path: fixture, mixed, resource })
  expect(receipt.files).toEqual([
    { file: 'chapter.typ', version: createHash('sha256').update(canonical).digest('hex'), lineEndingsNormalized: true },
    { file: 'bytes.png', version: createHash('sha256').update(Buffer.from(resource)).digest('hex') }
  ])
  const text = await page.evaluate(async (path) => (await import(path)).read('chapter.typ'), fixture)
  expect(text.text).toBe(canonical)
  const binary = await page.evaluate(async (path) => (await import(path)).read('bytes.png'), fixture)
  expect(binary.text).toBeNull()
  expect(binary.bytes).toEqual(resource)
})

test('Agent writes reconcile into the actual editor, preserve exact UTF-8 bytes and participate in Undo and History', async ({ page }) => {
  await open(page)
  await replace(page, 'Current text typed by the user.')
  const before = await read(page)
  expect(before.text).toBe('Current text typed by the user.')
  const changed = '\ufeff= Agent change\r\n\r\n真实编辑。\r\n'
  await page.evaluate(async ({ path, version, text }) => (await import(path)).write(text, version), { path: fixture, version: before.version, text: changed })
  expect((await read(page)).text).toBe(changed)
  await expect(page.getByTestId('monaco-source-editor')).toContainText('Agent change')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  // A same-bytes write must finish even when React does not publish another source revision.
  const current = await read(page)
  await page.evaluate(async ({ path, version, text }) => (await import(path)).write(text, version), { path: fixture, version: current.version, text: changed })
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
  const stale = await page.evaluate(async ({ path, version }) => {
    try { await (await import(path)).write('Stale overwrite', version); return '' } catch (error) { return String(error) }
  }, { path: fixture, version: before.version })
  expect(stale).toContain('changed after the Agent read')
  expect((await read(page)).text).toBe('Newer user input.')
  const latest = await read(page)
  await page.evaluate(async ({ path, version }) => (await import(path)).beginHeldWrite('Racing overwrite', version), { path: fixture, version: latest.version })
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
    { file: '中文 #%/chapter.typ', expectedVersion: null, bytes: [...new TextEncoder().encode('A new chapter.')] },
    { file: '中文 #%/data.bin', expectedVersion: null, bytes: resource }
  ]), { path: fixture, resource })
  const binary = await page.evaluate(async (path) => (await import(path)).read('中文 #%/data.bin'), fixture)
  expect(binary.bytes).toEqual(resource); expect(binary.text).toBeNull()
  const before = await read(page)
  await page.evaluate(async ({ path, version }) => (await import(path)).apply([{ file: 'main.typ', expectedVersion: version, bytes: null }]), { path: fixture, version: before.version })
  const snapshot = await page.evaluate(async (path) => (await import(path)).snapshot(), fixture)
  expect(snapshot.mainFilePath).toBeNull()
  expect(Object.keys(snapshot.files).some((path) => path.endsWith('chapter.typ'))).toBe(true)
  expect(Object.keys(snapshot.files).some((path) => path.endsWith('/main.typ'))).toBe(false)
})
