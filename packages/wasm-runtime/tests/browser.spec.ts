import { expect, test } from '@playwright/test'

test('the real browser runs the compiler in an isolated Worker', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/tests/browser.html')
  await page.getByRole('button', { name: 'Run checks' }).click()
  await page.getByRole('textbox', { name: 'Responsive input' }).fill('中文输入 while loading')
  await expect(page.locator('#status')).toHaveText(
    'PASS: Worker WASM compilation, source mapping, incremental frames, and diagnostics.',
    { timeout: 60_000 }
  )
  await expect(page.getByRole('textbox', { name: 'Responsive input' })).toHaveValue('中文输入 while loading')
  await expect(page.locator('#preview svg').first()).toBeVisible()
  expect(errors).toEqual([])
  await page.screenshot({ path: '../../.benchmarks/wasm-browser/preview.png' })
})
