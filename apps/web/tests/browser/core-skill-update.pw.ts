import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/core-skill-update.ts', import.meta.url))}`

test('browser installs one complete compatible core Skill collection for the next host', async ({ page }) => {
  await page.goto(fixture)
  const result = await page.evaluate(async (url) =>
    (await import(/* @vite-ignore */ url)).verifyCoreSkillUpdate(), driver)
  expect(result).toEqual({
    before: '0.15.0',
    installed: true,
    pinned: '0.15.0',
    after: '0.15.1',
    discovered: true
  })
})
