import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
const driver = `/@fs/${fileURLToPath(new URL('./fixtures/skills.ts', import.meta.url))}`

test('browser Skills remain lazy and load domain and shared package resources with integrity checks', async ({ page }) => {
  const assets: string[] = []
  page.on('request', (request) => { if (new URL(request.url()).pathname.startsWith('/agent-skills/')) assets.push(request.url()) })
  await page.goto('/')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  expect(assets).toEqual([])
  const result = await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifySkills(), driver)
  expect(result.core).toContain('# Typst Authoring')
  expect(result).toMatchObject({
    slides: true,
    index: true,
    packageRoutes: true,
    scorystRecipe: true,
    scorystDemo: true,
    cached: true,
    rejected: true,
    requests: 7
  })
})
