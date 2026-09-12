import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/agent-storage.ts', import.meta.url))}`
test('Agent checkpoints use real IndexedDB conflicts and repair interrupted calls without replay', async ({ page }) => {
  await page.goto(fixture)
  expect(await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyAgentStorage(), driver)).toEqual({
    checkpoints: true, conflicts: true, interrupted: true, noReplay: true, isolated: true, deleted: true
  })
})
