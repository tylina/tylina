import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/language-service.ts', import.meta.url))}`
test('real browser LSP provides source intelligence, shared fonts, diagnostics, and workspace isolation', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyLanguageService(), driver)).toEqual({
    completion: true, definition: true, hover: true, rename: true, tokens: true, colors: true, fonts: true, formatting: true, diagnostics: true, workspaceSwitch: true
  })
  expect(errors).toEqual([])
})

test('real browser LSP loads and removes fonts, resolves transitive packages, and invalidates byte resources', async ({ page }) => {
  const downloaded: string[] = []
  for (const name of ['tylina-browser-package', 'tylina-browser-dependency']) {
    const body = await readFile(new URL(`./fixtures/${name}.tar.gz`, import.meta.url))
    await page.route(`https://packages.typst.org/preview/${name}-1.0.0.tar.gz`, async (route) => {
      downloaded.push(name)
      await route.fulfill({ status: 200, contentType: 'application/gzip', body })
    })
  }
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyLanguageResources(), driver)).toEqual({
    importedFonts: true, removedFonts: true, byteResources: true, packages: true, transitive: true, invalidation: true
  })
  expect(downloaded.sort()).toEqual(['tylina-browser-dependency', 'tylina-browser-package'])
})

test('cancelled LSP reinitializes and receives current canonical source on the next sync', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyLanguageCancellation(), driver)).toBe(true)
})
