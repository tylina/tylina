import { expect, test } from '@playwright/test'
import { exerciseDocumentNavigation } from './fixtures/document-navigation'
import { savedMain } from './helpers'

test('keeps input queued behind repeated Document navigation when the provider opens a source surface', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await exerciseDocumentNavigation(page)
  const source = await savedMain(page)
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe(source)
  expect(errors).toEqual([])
})
