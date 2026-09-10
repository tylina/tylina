import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { webMenuAction } from './helpers'

for (const model of ['deepseek-v4-flash', 'deepseek-flash']) test(`${model} effort controls reach every model request and survive conversation reload`, async ({ page }) => {
  const api = await startAgentApi((round) => round === 0
    ? { tool: { name: 'tylina_validate_document', arguments: '{}' } } : { text: `Verified response ${round}.` })
  api.setModels([model, 'unsupported-model'])
  try {
    // The provider response is controlled; the application, SDK loop, storage and Typst compiler are real.
    await page.route('https://api.deepseek.com/**', async (route) => {
      const url = new URL(route.request().url())
      const response = await route.fetch({ url: new URL(`effort${url.pathname}`, api.baseUrl).href })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': new URL(page.url()).origin } })
    })
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto(process.env.TYLINA_AGENT_TEST_URL ?? './')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, 'https://api.deepseek.com', { model })
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    // Creating the ordinary Agent session publishes the provider's available settings before inference.
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    await expect(page.locator('.workspaceAgentSessionConfigSummary')).toBeVisible()
    await page.locator('.workspaceAgentSessionConfigSummary').click()
    if (model === 'deepseek-v4-flash') await page.getByRole('combobox', { name: 'Agent harness', exact: true }).selectOption('ai-sdk')
    await expect(page.getByRole('combobox', { name: 'Model', exact: true }).locator('option')).toHaveCount(2)
    const effort = page.getByRole('combobox', { name: 'Reasoning effort', exact: true })
    await expect(effort).toBeVisible()
    await expect(effort).toHaveValue('default')
    await effort.selectOption('max')
    await expect(effort).toBeEnabled()
    await page.screenshot({ path: '../../.benchmarks/web-agent-reasoning-effort.png' })
    await page.keyboard.press('Escape')
    await prompt.fill('Check the real document with maximum reasoning.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('Verified response 1.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    expect(api.requests).toHaveLength(2)
    for (const request of api.requests) expect(request.body).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'max' })
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent')
    await expect(page.getByText('Verified response 1.', { exact: true })).toBeVisible()
    expect(api.requests).toHaveLength(2)
    await page.locator('.workspaceAgentSessionConfigSummary').click()
    await expect(effort).toHaveValue('max')
    await expect(page.getByRole('combobox', { name: 'Model', exact: true }).locator('option')).toHaveCount(2)
    await effort.selectOption('none')
    await expect(effort).toBeEnabled()
    await page.keyboard.press('Escape')
    await prompt.fill('Continue without thinking.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('Verified response 2.', { exact: true })).toBeVisible()
    expect(api.requests.at(-1)!.body.thinking).toEqual({ type: 'disabled' })
    expect(api.requests.at(-1)!.body).not.toHaveProperty('reasoning_effort')
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    await page.locator('.workspaceAgentSessionConfigSummary').click()
    await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption('unsupported-model')
    await expect(effort).toHaveCount(0)
  } finally { await api.close() }
})
