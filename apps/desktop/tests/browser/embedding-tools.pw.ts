import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.ts', import.meta.url))}`

test('a host Agent reads and edits the live WASM document with permission, stale-write and Undo protection', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(fixture)
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).mountEditors(), driver)
  const first = page.frameLocator('#first iframe')
  await expect(first.locator('.typst-doc')).toBeVisible()
  const call = (name: string, input: unknown = {}, index = 0) => page.evaluate(async ({ driver, index, name, input }) =>
    (await import(/* @vite-ignore */ driver)).callTool(index, name, input), { driver, index, name, input })
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).listTools(0), driver))
    .toEqual(expect.arrayContaining([expect.objectContaining({ name: 'tylina_validate_document' }),
      expect.objectContaining({ name: 'tylina_write_file' }), expect.objectContaining({ name: 'tylina_materialize_template' })]))
  await expect(call('tylina_workspace_info', {}, 1)).rejects.toThrow('did not enable document tools')
  const file = '中文 #? %25.typ'
  const read = await call('tylina_read_file', { file })
  expect(read.structuredContent.text).toBe('First workspace.')
  const contents = '= Harness 文档\r\n\r\nShared canonical edits.'
  await call('tylina_write_file', { file, contents, expectedSha256: read.structuredContent.sha256 })
  expect((await call('tylina_read_file', { file })).structuredContent.text).toBe(contents)
  expect((await call('tylina_validate_document')).structuredContent.valid).toBe(true)
  expect((await call('tylina_document_outline')).structuredContent).toMatchObject({ valid: true, headingCount: 1,
    headings: [expect.objectContaining({ title: 'Harness 文档' })] })
  await expect(call('tylina_write_file', { file, contents: 'Stale overwrite.', expectedSha256: read.structuredContent.sha256 }))
    .rejects.toThrow('changed after the Agent read it')
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await call('tylina_read_file', { file })).structuredContent.text).toBe('First workspace.')
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Redo', exact: true }).click()
  await expect.poll(async () => (await call('tylina_read_file', { file })).structuredContent.text).toBe(contents)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).main(1), driver)).toBe('Second workspace.')
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.dispose(0); api.dispose(1)
  }, driver)
  expect(errors).toEqual([])
})
