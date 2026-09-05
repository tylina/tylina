import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'

test('real WASM exports metadata, PDF, SVG and selected PNG pages, and rejects disk writes without losing source', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`/@fs/${fileURLToPath(new URL('./fixtures/storage.html', import.meta.url))}`)
  const result = await page.evaluate(async (url) => (await import(/* @vite-ignore */ url)).verifyExports(),
    `/@fs/${fileURLToPath(new URL('./fixtures/exports.ts', import.meta.url))}`)
  expect(result.query).toEqual({ message: '真实备注' })
  expect(result.recovered).toEqual(result.query)
  expect(result.queryPath).toBeNull()
  expect(result.pdf).toBe('%PDF-')
  expect(result.pdfPath).toBeNull()
  expect(result.svgPages).toBe(2)
  expect(result.svg).toEqual([{ page: 0, path: null, valid: true }, { page: 1, path: null, valid: true }])
  expect(result.pngPages).toBe(2)
  expect(result.png).toEqual([{ page: 1, path: null, signature: [137, 80, 78, 71, 13, 10, 26, 10] }])
  expect(result.writeError).toContain('filesystem export is unavailable')
  expect(errors).toEqual([])
})
