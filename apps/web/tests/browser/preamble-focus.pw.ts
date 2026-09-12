import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import type { mountPreamble } from './fixtures/preamble-focus'

declare global { interface Window { preambleFocus: ReturnType<typeof mountPreamble> } }
const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/preamble-focus.tsx', import.meta.url))}`

test('Preamble owns native input during mount and reactivation commits', async ({ page }) => {
  await page.goto(fixture)
  await page.evaluate(async (url) => {
    window.preambleFocus = (await import(/* @vite-ignore */ url)).mountPreamble()
  }, driver)
  expect(await page.evaluate(() => window.preambleFocus.focus())).toEqual([true])
  await page.keyboard.insertText('中文 😀')
  expect(await page.evaluate(() => window.preambleFocus.text())).toBe('中文 😀\nBody.')
  const input = await page.context().newCDPSession(page)
  await input.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
  await input.send('Input.insertText', { text: '测试' })
  await input.detach()
  expect(await page.evaluate(() => window.preambleFocus.text())).toBe('中文 😀测试\nBody.')
  await page.evaluate(() => window.preambleFocus.deactivate())
  await page.getByText('Browser workspace verification').click()
  await page.evaluate(() => window.preambleFocus.activate())
  expect((await page.evaluate(() => window.preambleFocus.focus())).at(-1)).toBe(true)
  await page.keyboard.insertText(' next')
  expect(await page.evaluate(() => window.preambleFocus.text())).toBe('中文 😀测试 next\nBody.')
  await page.evaluate(() => window.preambleFocus.dispose())
})
