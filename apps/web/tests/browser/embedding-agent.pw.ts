import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/embedding.ts', import.meta.url))}`

test('the host owns Agent navigation while document tools retain real main and export control', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(fixture)
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).mountEditors(false, true), driver)
  const first = page.frameLocator('#first iframe')
  const second = page.frameLocator('#second iframe')
  await expect(first.locator('.typst-doc')).toBeVisible()
  await first.getByRole('button', { name: 'Agent', exact: true }).click()
  const opens = () => page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).agentOpens, driver)
  await expect.poll(opens).toBe(1)
  await expect(first.locator('.workspaceAgentDock')).toHaveCount(0)
  await first.getByTestId('document-input-bridge').focus()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+A' : 'Control+Shift+A')
  await expect.poll(opens).toBe(2)
  await first.getByRole('button', { name: 'Main menu', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Display', exact: true }).click()
  await first.getByRole('menuitem', { name: 'Agent', exact: true }).click()
  await expect.poll(opens).toBe(3)
  await second.getByRole('button', { name: 'Agent', exact: true }).click()
  await expect(second.locator('.workspaceAgentDock')).toBeVisible()
  expect(await opens()).toBe(3)
  const call = (name: string, input: unknown = {}) => page.evaluate(async ({ driver, name, input }) =>
    (await import(/* @vite-ignore */ driver)).callTool(0, name, input), { driver, name, input })
  const command = (command: string, args: object = {}) => call('tylina', { command, args })
  expect((await command('workspace.info')).structuredContent.mainFile).toBe('中文 #? %25.typ')
  await call('write', { file_path: 'next.typ', content: '= Host Agent\n\nShared tools.' })
  await command('document.setMain', { file: 'next.typ' })
  expect((await command('document.validate')).structuredContent.valid).toBe(true)
  await command('document.export', { format: 'pdf', destination: 'exports/Host.pdf' })
  const bytes = await page.evaluate(async (url) => {
    const workspace = await (await import(/* @vite-ignore */ url)).snapshot(0)
    return [...workspace.resources['exports/Host.pdf'].slice(0, 5)]
  }, driver)
  expect(new TextDecoder().decode(new Uint8Array(bytes))).toBe('%PDF-')
  await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).rejectAgentOpen(true), driver)
  await first.getByRole('button', { name: 'Agent', exact: true }).click()
  await expect(first.locator('#web-notice')).toHaveText('The host conversation is unavailable')
  await expect(first.locator('.workspaceAgentDock')).toHaveCount(0)
  expect((await command('document.validate')).structuredContent.valid).toBe(true)
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.rejectAgentOpen(false)
    await api.replace(0)
  }, driver)
  await first.getByRole('button', { name: 'Agent', exact: true }).click()
  await expect.poll(opens).toBe(4)
  await page.evaluate(async (url) => {
    const api = await import(/* @vite-ignore */ url)
    api.dispose(0); api.dispose(1)
  }, driver)
  expect(errors).toEqual([])
})
