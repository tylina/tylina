import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/pi-storage.ts', import.meta.url))}`
test('Pi byte storage preserves old sessions, atomic appends, Unicode, isolation, limits and complete deletion', async ({ page }) => {
  await page.goto(fixture)
  const result = await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyPiStorage(), driver)
  expect(result.migrated).toEqual(result.original)
  expect(result.lines).toEqual(['中文'])
  expect(result.text).toBe('中文\nsecond\nlast')
  expect(result.isolated).toBe(false)
  expect(result.concurrent.sort((a: number, b: number) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => index))
  expect(result.failed).toBe(true)
  expect(result.afterFailure).toBe(result.text)
  expect(result.renamed).toBe(result.text)
  expect(result.previous).toBe(false)
  expect(result.removed).toBeNull()
  expect(result.files).toEqual([])
  expect(result.staleWrite).toBe(false)
})

test('Pi storage rolls back quota failures, replacements and cancellation before accepting another append', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyPiStorageFaults(), driver)).toEqual({
    quota: false, replace: false, afterQuota: 'durable', directory: false, aborted: false, afterAbort: 'durable', continued: 'durable again'
  })
})

test('a blocked conversation database upgrade returns an actionable error and can be retried', async ({ page }) => {
  test.setTimeout(10_000)
  await page.goto(fixture)
  const result = await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyBlockedPiMigration(), driver)
  expect(result.failure).toContain('Close other Tylina tabs')
  expect(result.retry).toEqual([])
})
