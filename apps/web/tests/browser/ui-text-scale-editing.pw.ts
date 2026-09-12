import { expect, test } from '@playwright/test'
import { verifySelectionHandoff } from './fixtures/selection-handoff'
import { exerciseDocumentNavigation } from './fixtures/document-navigation'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.editorTypography', JSON.stringify({
      uiScale: 1.5, sourceFontFamily: 'monospace', sourceFontSize: 13, aiFontSize: 11
    }))
  })
  await page.goto('./')
})

test('150% text preserves Document selection, Lens input, and undo', async ({ page }) => {
  await verifySelectionHandoff(page)
})

test('150% text preserves pointer navigation and Chinese input across Source and Document', async ({ page }) => {
  test.setTimeout(120_000)
  await exerciseDocumentNavigation(page)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})
