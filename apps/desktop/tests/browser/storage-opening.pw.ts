import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/storage-opening.ts', import.meta.url))}`
test('history retries a synchronous IndexedDB denial instead of retaining a rejected connection', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyHistoryOpenRetry(), driver)).toBe(true)
})

test('a blocked upgrade fails explicitly, abandons late upgrades, and permits a clean retry', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyBlockedOpening(), driver)).toBe(true)
})
