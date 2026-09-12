import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/history.ts', import.meta.url))}`
test('real IndexedDB history serializes concurrent connections, prunes objects and recovers aborted writes', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyHistoryStorage(), driver)).toEqual({
    concurrent: true, bounded: true, deduplicated: true, atomicAbort: true, retry: true, reopened: true, isolated: true
  })
})
