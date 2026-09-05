import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/storage.ts', import.meta.url))}`
test('workspace URL identities migrate existing records and commit atomically with source', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyAddressMigration(), driver)).toBe(true)
})
test('IndexedDB restores bytes, merges independent edits, and protects conflicts and aborted writes', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyStorage(), driver)).toEqual({
    restored: true, merged: true, conflicted: true, atomicAbort: true, watched: true, deletionProtected: true
  })
})
test('browser files, Unicode paths, binary resources, and archive recovery use the same workspace', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyFilesAndArchives(), driver)).toEqual({
    renamed: true, moved: true, containment: true, sourceZip: true, binaryZip: true, truncatedRejected: true
  })
})
