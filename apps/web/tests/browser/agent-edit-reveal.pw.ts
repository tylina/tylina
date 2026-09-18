import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { savedMain, webMenuAction } from './helpers'

for (const slides of [false, true]) for (const nested of [false, true]) test(`Agent edits animate and reveal ${nested ? 'nested slides' : 'pages'} in ${slides ? 'Slides' : 'Document'} mode`, async ({ page }) => {
  const plain = '#set page(width: 600pt, height: 420pt)\n= First page\n\nKeep this page.\n#pagebreak()\n= Second page\n\nKeep this too.\n#pagebreak()\n= Third page\n\nChange this sentence.\n'
  const source = nested ? '#set page(width: 600pt, height: 420pt)\n#let slide(body) = { pagebreak(weak: true); block(body) }\n#slide[= First page\nKeep this page.]\n#slide[= Second page\nKeep this too.]\n#slide[= Third page\nChange this sentence.]\n' : plain
  const api = await startAgentApi((round) => {
    const calls = [
      { name: 'read', arguments: '{"file_path":"main.typ"}' },
      { name: 'edit', arguments: JSON.stringify({ file_path: 'main.typ', old_string: 'Change this sentence.', new_string: 'The Agent updated this sentence.' }) },
      { name: 'tylina', arguments: '{"command":"document.validate"}' }
    ]
    return round < calls.length ? { tool: calls[round] } : { text: 'The third page was updated.' }
  })
  try {
    await page.addInitScript(() => {
      localStorage.setItem('tylina.locale', 'en')
      localStorage.setItem('tylina.getting-started.acknowledged', 'true')
    })
    await page.goto('./')
    const root = page.getByTestId('tylina-root')
    await expect(root).toHaveAttribute('data-compile-status', 'success')
    await page.getByRole('button', { name: 'Split', exact: true }).click()
    await page.getByTestId('monaco-source-editor').click({ position: { x: 140, y: 20 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
    await page.keyboard.insertText(source)
    await expect.poll(() => savedMain(page)).toBe(source)
    await expect(root).toHaveAttribute('data-compile-status', 'success')
    await page.getByRole('button', { name: 'Split', exact: true }).click()
    const settings = await configureAgent(page, api.baseUrl)
    await settings.locator('.appSettingsClose').click()
    if (slides) await page.locator('#web-toolbar').getByRole('button', { name: 'Slides', exact: true }).click()
    await webMenuAction(page, 'Tools', 'Agent')
    const preview = page.getByTestId('document-preview')
    await preview.evaluate((element) => element.scrollTo({ top: 0 }))
    await preview.evaluate((element) => {
      const observed = { highlights: 0, pages: [] as string[] }; (window as any).editAnimation = observed
      const observer = new MutationObserver(() => {
        for (const box of element.querySelectorAll('[data-testid="external-edit-transition-box"]')) {
          observed.highlights++; const page = box.closest('[data-page-index]')?.getAttribute('data-page-index')
          if (page && !observed.pages.includes(page)) observed.pages.push(page)
        }
      })
      observer.observe(element, { subtree: true, childList: true, attributes: true })
    })
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Change the sentence on the third page.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'The third page was updated.',
      { exact: true }
    )).toHaveCount(1)
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toBe(source.replace('Change this sentence.', 'The Agent updated this sentence.'))
    await expect(root).toHaveAttribute('data-compile-status', 'success')
    const third = page.locator('.typstPage[data-page-index="2"]')
    await expect(third).toBeInViewport()
    await expect(page.getByTestId('external-edit-transition')).toHaveCount(0, { timeout: 15_000 })
    const observed = await page.evaluate(() => (window as any).editAnimation)
    expect(observed.highlights).toBeGreaterThan(0)
    expect(observed.pages).toContain('2')
    await expect(page.getByTestId('external-edit-transition-box')).toHaveCount(0)
    await page.screenshot({ path: `../../.benchmarks/agent-edit-reveal-${slides ? 'slides' : 'document'}-${nested ? 'nested' : 'plain'}.png` })
  } finally { await api.close() }
})
