import { expect, test } from '@playwright/test'

test('production Worker client lazily loads CJK/math fonts and uses the shared protocol', async ({ page }) => {
  const downloadedFonts = new Set<string>()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (['.otf', '.ttf', '.ttc'].some((suffix) => new URL(request.url()).pathname.endsWith(suffix))) downloadedFonts.add(request.url())
  })
  await page.goto('http://127.0.0.1:4180/tests/worker-client.html')
  expect(downloadedFonts.size).toBe(0)
  await page.locator('#run').click()
  await page.locator('#input').fill('输入不等待编译')
  await expect(page.locator('#input')).toHaveValue('输入不等待编译')
  await expect(page.locator('#status')).toHaveText('PASS: text, new', { timeout: 60_000 })
  await expect(page.locator('#preview svg')).toBeVisible()
  expect([...downloadedFonts].some((url) =>
    ['NotoSansCJK', 'NotoSansSC'].some((family) => url.includes(family)))).toBe(true)
  expect(downloadedFonts.size).toBeLessThan(8)
  expect(errors).toEqual([])
  downloadedFonts.clear()
  for (const suffix of ['otf', 'ttf', 'ttc']) await page.route(`**/*.${suffix}*`, (route) => route.abort())
  await page.route('**/*.wasm*', (route) => route.abort())
  await page.reload()
  await page.locator('#run').click()
  await expect(page.locator('#status')).toHaveText('PASS: text, new', { timeout: 60_000 })
  expect(downloadedFonts.size).toBe(0)
  expect(errors).toEqual([])
})
