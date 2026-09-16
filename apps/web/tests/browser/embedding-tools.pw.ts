import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readToolText } from './fixtures/read-tool-result'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.ts', import.meta.url))}`

test('a host Agent can continue from its own write while preserving Undo history', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(fixture)
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).mountEditors(), driver)
  const first = page.frameLocator('#first iframe')
  await expect(first.locator('.typst-doc')).toBeVisible()
  const call = (name: string, input: unknown = {}, index = 0) => page.evaluate(async ({ driver, index, name, input }) =>
    (await import(/* @vite-ignore */ driver)).callTool(index, name, input), { driver, index, name, input })
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).listTools(0), driver))
    .toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'tylina' }),
      expect.objectContaining({ name: 'read' }),
      expect.objectContaining({ name: 'edit' }),
      expect.objectContaining({ name: 'write' }),
      expect.objectContaining({ name: 'remove' }),
      expect.objectContaining({ name: 'list' })
    ]))
  await expect(call('tylina', { command: 'workspace.info', args: {} }, 1))
    .rejects.toThrow('did not enable document tools')
  await expect(call('tylina_read_file', { file: 'main.typ' }))
    .rejects.toThrow('Unknown Tylina tool')
  const file = '中文 #? %25.typ'
  const read = await call('read', { file_path: file })
  expect(readToolText(read)).toBe('First workspace.')
  const contents = '= Harness 文档\r\n\r\nShared canonical edits.'
  await call('write', { file_path: file, content: contents })
  const revised = `${contents}\r\n\r\nSecond Agent write.`
  await call('write', { file_path: file, content: revised })
  expect((await call('tylina', { command: 'document.validate', args: {} })).structuredContent.valid).toBe(true)
  expect((await call('tylina', { command: 'document.outline', args: {} })).structuredContent)
    .toMatchObject({ valid: true, headingCount: 1,
    headings: [expect.objectContaining({ title: 'Harness 文档' })] })
  expect(readToolText(await call('read', { file_path: file }))).toBe(revised.replaceAll('\r\n', '\n'))
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => readToolText(await call('read', { file_path: file })))
    .toBe(contents.replaceAll('\r\n', '\n'))
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => readToolText(await call('read', { file_path: file }))).toBe('First workspace.')
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Redo', exact: true }).click()
  await expect.poll(async () => readToolText(await call('read', { file_path: file })))
    .toBe(contents.replaceAll('\r\n', '\n'))
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Redo', exact: true }).click()
  await expect.poll(async () => readToolText(await call('read', { file_path: file })))
    .toBe(revised.replaceAll('\r\n', '\n'))
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(1), driver)).toBe('Second workspace.')
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.dispose(0); api.dispose(1)
  }, driver)
  expect(errors).toEqual([])
})
