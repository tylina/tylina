import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/git-storage.ts', import.meta.url))}`
test('Git v2 migration, atomic object publication, cross-tab commits and cleanup preserve canonical source', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyGitStorage(), driver)).toEqual({
    migrated: true, atomic: true, concurrent: true, canonical: true, deleted: true
  })
})

test('Git v3 migration preserves unpublished commits and recovers each parent tree', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyGitV3Migration(), driver)).toBe(true)
})
