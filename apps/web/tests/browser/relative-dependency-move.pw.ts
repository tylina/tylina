import { expect, test } from '@playwright/test'
import { readToolText } from './fixtures/read-tool-result'

test('moving an include with its own relative dependency keeps both reference directions valid', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/include-invalidation-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/include-invalidation-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const editor = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { name: 'Transitive includes', mainFile: 'main.typ', folders: ['archive'],
        files: { 'main.typ': '#include "part.typ"\n', 'part.typ': '#include "details.typ"\n', 'details.typ': '= Original dependency\n' } },
      async onSave(workspace: any) { (window as any).saved = workspace }
    })
    Object.assign(window, { editor })
  })
  const frame = page.frameLocator('#editor iframe')
  const tool = (name: string, input: object = {}) => page.evaluate(({ name, input }) =>
    (window as any).editor.callTool(name, input), { name, input })
  const command = (command: string, args: object = {}) => tool('tylina', { command, args })
  const validate = async () => (await command('document.validate')).structuredContent.valid
  expect(await validate()).toBe(true)
  await expect(frame.locator('.typst-doc').first()).toBeVisible()
  await command('view.set', { target: 'workspace', value: true })
  await command('view.set', { target: 'workspaceView', value: 'files' })
  await command('view.set', { target: 'mode', value: 'split' })
  await frame.locator('.workspaceFileButton').filter({ hasText: 'part.typ' }).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const name = frame.getByRole('textbox', { name: 'Rename', exact: true })
  await name.fill('renamed.typ'); await name.press('Enter')
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })).toBeVisible()
  expect(await validate()).toBe(true)
  await expect(frame.locator('.typst-doc').first()).toBeVisible()
  const readMain = async () => readToolText(await tool('read', { file_path: 'main.typ' }))
  expect(await readMain()).toBe('#include "renamed.typ"')
  expect((await command('render.summary')).structuredContent.pageCount).toBe(1)
  await frame.locator('.workspaceFileButton').filter({ hasText: 'main.typ' }).click()
  await frame.getByTestId('monaco-source-editor').click({ position: { x: 140, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(readMain).toBe('#include "part.typ"')
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'part.typ' })).toBeVisible()
  expect(await validate()).toBe(true)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(readMain).toBe('#include "renamed.typ"')
  await expect(frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })).toBeVisible()
  expect(await validate()).toBe(true)
  expect((await command('render.summary')).structuredContent.pageCount).toBe(1)
  await frame.locator('.workspaceFileButton').filter({ hasText: 'renamed.typ' })
    .dragTo(frame.locator('.workspaceFolderItem').filter({ hasText: 'archive' }))
  await frame.getByRole('alertdialog').getByRole('button', { name: 'Move', exact: true }).click()
  await expect.poll(readMain).toBe('#include "archive/renamed.typ"')
  expect(readToolText(await tool('read', { file_path: 'archive/renamed.typ' })))
    .toBe('#include "../details.typ"')
  expect(await validate()).toBe(true)
  expect((await command('workspace.save')).structuredContent.saved).toBe(true)
  expect(await page.evaluate(() => (window as any).saved.files)).toEqual({
    'main.typ': '#include "archive/renamed.typ"\n',
    'archive/renamed.typ': '#include "../details.typ"\n',
    'details.typ': '= Original dependency\n'
  })
  await frame.getByTestId('monaco-source-editor').click({ position: { x: 140, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(readMain).toBe('#include "renamed.typ"')
  expect(await validate()).toBe(true)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(readMain).toBe('#include "archive/renamed.typ"')
  expect(readToolText(await tool('read', { file_path: 'archive/renamed.typ' })))
    .toBe('#include "../details.typ"')
  expect(await validate()).toBe(true)
  await page.screenshot({ path: '../../.benchmarks/web-transitive-include-move.png' })
  expect(errors).toEqual([])
  await page.evaluate(() => (window as any).editor.dispose())
})
