import { expect, test } from '@playwright/test'
import { exerciseDocumentNavigation } from './fixtures/document-navigation'
import { savedMain, webMenuAction } from './helpers'
import { observeDocumentNavigation } from './fixtures/navigation-observer'
import { writeFile } from 'node:fs/promises'

for (const delayMs of [0, 80]) test(`keeps input behind Document navigation and source-surface handoff with ${delayMs}ms delayed receipts`, async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const observation = await observeDocumentNavigation(page, delayMs)
  await page.goto('./')
  try {
    await exerciseDocumentNavigation(page)
    if (delayMs > 0) expect((await observation()).delayed).toBeGreaterThan(0)
  } catch (error) {
    const path = info.outputPath('navigation-events.json')
    await writeFile(path, JSON.stringify(await observation(), null, 2))
    await info.attach('navigation-events', { contentType: 'application/json', path })
    throw error
  }
  const source = await savedMain(page)
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe(source)
  expect(errors).toEqual([])
})

test('accepts immediate input after Preamble Escape and boundary-arrow exits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('Body.')
  await expect.poll(() => savedMain(page)).toBe('Body.')
  for (let index = 0; index < 12; index++) {
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await webMenuAction(page, 'Display', 'Toggle Preamble Area')
    const preamble = page.getByTestId('document-preamble-area')
    await expect(preamble).toBeVisible()
    await preamble.getByRole('textbox', { name: 'Editor content', exact: true }).focus()
    await page.keyboard.press(index % 2 ? 'ArrowRight' : 'Escape')
    await page.keyboard.insertText(`Return ${index}. `)
    await expect.poll(() => savedMain(page)).toContain(`Return ${index}. `)
    await expect(preamble).toHaveCount(0)
  }
})
