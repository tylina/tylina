import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/dependency-recovery.ts', import.meta.url))}`

for (const mode of ['compiler', 'language'] as const) {
  for (const dependency of ['font', 'package'] as const) {
    test(`${mode} recovers when edits remove an unavailable ${dependency}`, async ({ page }) => {
      let failedDownloads = 0
      await page.route(dependency === 'package' ? '**/tylina-browser-package-1.0.0.tar.gz' : '**/NotoSerifCJKsc-Regular.otf', async (route) => {
        failedDownloads++
        await route.fulfill({ status: 503, body: 'Temporarily unavailable' })
      })
      await page.goto(fixture)
      expect(await page.evaluate(async ({ driver, mode, dependency }) =>
        (await import(/* @vite-ignore */ driver)).verifyDependencyRecovery(mode, dependency), { driver, mode, dependency })).toBe(true)
      expect(failedDownloads).toBeGreaterThan(0)
    })

    test(`${mode} retries an unavailable ${dependency} without requiring source edits`, async ({ page }) => {
      let attempts = 0
      for (const name of ['tylina-browser-package', 'tylina-browser-dependency']) {
        const body = await readFile(new URL(`./fixtures/${name}.tar.gz`, import.meta.url))
        await page.route(`**/${name}-1.0.0.tar.gz`, async (route) => {
          if (dependency === 'package' && name === 'tylina-browser-package' && attempts++ === 0) {
            await route.fulfill({ status: 503, body: 'Temporarily unavailable' })
          } else await route.fulfill({ status: 200, contentType: 'application/gzip', body })
        })
      }
      if (dependency === 'font') await page.route('**/NotoSerifCJKsc-Regular.otf', async (route) => {
        if (attempts++ === 0) await route.fulfill({ status: 503, body: 'Temporarily unavailable' })
        else await route.continue()
      })
      await page.goto(fixture)
      expect(await page.evaluate(async ({ driver, mode, dependency }) =>
        (await import(/* @vite-ignore */ driver)).verifyDependencyRecovery(mode, dependency, true), { driver, mode, dependency })).toBe(true)
      expect(attempts).toBeGreaterThanOrEqual(2)
    })
  }
}
