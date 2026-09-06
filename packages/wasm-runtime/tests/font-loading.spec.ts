import { expect, test } from '@playwright/test'

test('independent compiler Workers download each cold font once and reuse it after reload', async ({ page }) => {
  let downloads = 0
  await page.route('**/IBMPlexSerif-Regular.otf', async (route) => {
    downloads++
    // Both workers reach the cold cache while the actual asset request is pending.
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.continue()
  })
  await page.goto('http://127.0.0.1:4180/tests/worker-client.html')
  expect(downloads).toBe(0)
  const compile = () => page.evaluate(async () => {
    const driver = '/tests/font-loading.ts'
    return (await import(/* @vite-ignore */ driver)).compileSharedFont()
  })
  expect(await compile()).toEqual([1, 1])
  expect(downloads).toBe(1)
  await page.reload()
  expect(await compile()).toEqual([1, 1])
  expect(downloads).toBe(1)
})
