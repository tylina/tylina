import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.ts', import.meta.url))}`
const file = '中文 #? %25.typ'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.externalEditAnimation', 'off'))
  await page.goto(fixture)
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).mountEditors(true), driver)
  await expect(page.frameLocator('#first iframe').locator('.typst-doc')).toBeVisible()
})

test('external host bytes refresh the same WASM editor, preserving its source history and resource identity', async ({ page }) => {
  const first = page.frameLocator('#first iframe')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const main = () => page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(0), driver)
  const call = (name: string, input: unknown = {}) => page.evaluate(async ({ driver, name, input }) =>
    (await import(/* @vite-ignore */ driver)).callTool(0, name, input), { driver, name, input })
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).split(0), driver)
  const monaco = await first.getByTestId('monaco-source-editor').locator('.monaco-editor[role="code"]').elementHandle()
  await first.getByTestId('monaco-source-editor').click({ position: { x: 90, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('X')
  const local = 'First workspace.X'
  await expect.poll(main).toBe(local)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).save(0), driver)).toBe(true)
  const external = '\ufeff= 外部更新\r\n\r\nA shared document.\r\n'
  await page.evaluate(async ({ driver, file, external }) => {
    const api = await import(/* @vite-ignore */ driver)
    const next = await api.snapshot(0)
    next.files[file] = external
    next.resources['data/ascii.txt'] = new TextEncoder().encode('External bytes.')
    await api.refresh(0, next)
  }, { driver, file, external })
  await expect.poll(main).toBe(external)
  expect(await monaco!.evaluate((element) => element.isConnected)).toBe(true)
  expect((await call('tylina', {
    command: 'document.validate',
    args: {}
  })).structuredContent.valid).toBe(true)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).bytes(0), driver)).toEqual([...Buffer.from('External bytes.')])
  const edit = async (name: string) => {
    await first.getByRole('button', { name: 'Main menu', exact: true }).click()
    await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    await first.getByRole('menuitem', { name, exact: true }).click()
  }
  await edit('Undo')
  await expect.poll(main).toBe(local)
  await edit('Undo')
  await expect.poll(main).toBe('First workspace.')
  await edit('Redo')
  await expect.poll(main).toBe(local)
  await edit('Redo')
  await expect.poll(main).toBe(external)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(1), driver)).toBe('Second workspace.')
  expect(errors).toEqual([])
})

test('an external update never silently overwrites unsaved source after the host rejects a save', async ({ page }) => {
  const first = page.frameLocator('#first iframe')
  const main = () => page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(0), driver)
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.rejectSaves(true)
    await api.split(0)
  }, driver)
  await first.getByTestId('monaco-source-editor').click({ position: { x: 90, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nUnsaved user text.')
  await expect(first.locator('#web-notice')).toContainText('Host storage is unavailable')
  await page.evaluate(async ({ driver, file }) => {
    const api = await import(/* @vite-ignore */ driver)
    const next = await api.snapshot(0)
    next.files[file] = 'External replacement.'
    await api.refresh(0, next)
  }, { driver, file })
  await expect(first.locator('.workspaceSaveNotice')).toContainText('changed')
  expect(await main()).toBe('First workspace.\n\nUnsaved user text.')
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(1), driver)).toBe('Second workspace.')
})
