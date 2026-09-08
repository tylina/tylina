import { expect, test } from '@playwright/test'

test('independent Workers share lazy fonts, reuse unavailable downloads, and repair corrupt cache', async ({ page }) => {
  let downloads = 0
  let unavailable = false
  await page.route('**/IBMPlexSerif-Regular.otf', async (route) => {
    downloads++
    if (unavailable) {
      await route.abort('internetdisconnected')
      return
    }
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
  unavailable = true
  await page.reload()
  expect(await compile()).toEqual([1, 1])
  expect(downloads).toBe(1)

  // A new compiler must validate persisted bytes, rather than trust cache presence.
  const corrupted = await page.evaluate(async () => {
    let count = 0
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        if (!new URL(request.url).pathname.endsWith('/IBMPlexSerif-Regular.otf')) continue
        await cache.put(request, new Response('corrupt font bytes'))
        count++
      }
    }
    return count
  })
  expect(corrupted).toBe(1)
  unavailable = false
  expect(await compile()).toEqual([1, 1])
  expect(downloads).toBe(2)
})
