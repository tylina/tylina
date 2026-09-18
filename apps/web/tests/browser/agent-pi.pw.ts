import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { savedMain, webMenuAction } from './helpers'

test('the Pi conversation uses the shared Dock, edits real documents, and restores its complete history offline', async ({ page }) => {
  test.setTimeout(120_000)
  const api = await startAgentApi()
  api.setModels(['deepseek-flash', 'deepseek-v4-pro', 'custom-model'])
  let offline = false
  try {
    await page.route('https://api.deepseek.com/**', async (route) => {
      if (offline) { await route.abort(); return }
      const url = new URL(route.request().url())
      const response = await route.fetch({ url: new URL(`workspace${url.pathname}`, api.baseUrl).href })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': new URL(page.url()).origin } })
    })
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto(process.env.TYLINA_AGENT_TEST_URL ?? './')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, 'https://api.deepseek.com', {
      images: true,
      model: 'deepseek-flash'
    })
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    const config = page.locator('.workspaceAgentSessionConfigSummary')
    await config.click()
    const harness = page.getByRole('combobox', { name: 'Agent harness', exact: true })
    await expect(harness).toHaveCount(0)
    const modelChoice = page.getByRole('combobox', { name: 'Model', exact: true })
    for (const id of ['deepseek-v4-pro', 'custom-model', 'deepseek-flash']) {
      await modelChoice.selectOption(id)
      await expect(harness).toHaveCount(0)
        await expect(modelChoice.locator('option')).toHaveCount(3)
    }
    await page.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption('max')
    await page.screenshot({ path: '../../.benchmarks/web-agent-pi-settings.png' })
    await page.keyboard.press('Escape')
    await prompt.fill('Use Pi to edit this document and preserve the conversation.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    const finalAnswer = agent.getByText(
      'The workspace was updated and compiled successfully.',
      { exact: true }
    )
    await expect(finalAnswer).toHaveCount(1, { timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toBe('= Browser Agent\n\nEdited through the real workspace. 中文。\n')
    expect(api.requests).toHaveLength(7)
    for (const request of api.requests) expect(request.body).toMatchObject({ model: 'deepseek-flash', reasoning_effort: 'max' })
    const renderContinuation = api.requests[6]!.body.messages
    const renderReceipt = renderContinuation.find((message: any) => message.role === 'tool' &&
      typeof message.content === 'string' && message.content.includes('Rendered page 1'))
    const renderImage = renderContinuation.find((message: any) => Array.isArray(message.content) &&
      message.content.some((part: { image_url?: { url?: string } }) => part.image_url?.url?.startsWith('data:image/png;base64,')))
    expect(renderReceipt.content).toContain('Image delivery: included 1 image')
    expect(renderImage.content[1].image_url.url).toMatch(/^data:image\/png;base64,iVBOR/u)
    await expect(page.getByTestId('external-edit-transition-box')).toHaveCount(0)
    await page.screenshot({ path: '../../.benchmarks/web-agent-pi.png' })
    offline = true
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
    await expect(page.getByRole('paragraph').filter({ hasText: 'Use Pi to edit this document and preserve the conversation.' })).toBeVisible()
    await expect(finalAnswer).toHaveCount(1)
    await expect(agent.getByRole('alert')).toHaveCount(0)
    const usage = page.locator('[data-agent-usage-trigger]')
    await expect(usage).toHaveAttribute('aria-label', 'Latest reported request: 20 input, 8 output tokens · 196 reported session tokens')
    expect(api.requests).toHaveLength(7)
    await config.click()
    await expect(harness).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Reasoning effort', exact: true })).toHaveValue('max')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.getByRole('combobox', { name: 'Model', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await page.locator('.workspaceAgentSessionConfigText strong').evaluateAll((labels) =>
      labels.every((label) => label.scrollWidth <= label.clientWidth))).toBe(true)
    await page.screenshot({ path: '../../.benchmarks/web-agent-pi-settings-dark-narrow.png', animations: 'disabled' })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption('deepseek-v4-pro')
    await page.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption('none')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Previous conversations', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Previous conversations', exact: true })).toContainText('Use Pi to edit this document')
    await page.keyboard.press('Escape')
    offline = false
    await prompt.fill('Continue without repeating the earlier edit.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect.poll(() => api.requests.length).toBe(8)
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    expect(api.requests[7].body).toMatchObject({ model: 'deepseek-v4-pro', thinking: { type: 'disabled' } })
    expect(api.requests[7].body).not.toHaveProperty('reasoning_effort')
    expect(await savedMain(page)).toBe('= Browser Agent\n\nEdited through the real workspace. 中文。\n')
    // Retiring a model must keep the conversation readable and require an explicit replacement.
    api.setModels(['deepseek-flash'])
    await prompt.fill('Use the current model if it is still available.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByRole('complementary', { name: 'Agent', exact: true }).getByRole('alert')).toContainText('model is unavailable')
    expect(api.requests).toHaveLength(8)
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
    await config.click()
    const model = page.getByRole('combobox', { name: 'Model', exact: true })
    await expect(model).toHaveValue('deepseek-v4-pro')
    await model.selectOption('deepseek-flash')
    await page.keyboard.press('Escape')
    await prompt.fill('Continue with the replacement I selected.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect.poll(() => api.requests.length).toBe(9)
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    expect(api.requests[8].body.model).toBe('deepseek-flash')
  } finally { await api.close() }
})

test('Pi cancellation, provider failure and interrupted reload preserve edits without replay', async ({ page }) => {
  test.setTimeout(120_000)
  const contents = '= Pi recovery\n\nThis edit must happen once.\n'
  const api = await startAgentApi((round, body) => {
    if (round === 0) return { tool: { name: 'read', arguments: '{"file_path":"main.typ"}' } }
    if (round === 1) {
      api.stallNext()
      return { tool: { name: 'write', arguments: JSON.stringify({ file_path: 'main.typ', content: contents }) } }
    }
    return { text: `Recovered response ${round}.` }
  })
  api.setModels(['custom-model'])
  try {
    // Preserve fetch's real streaming/abort behavior; only redirect the controlled provider endpoint.
    await page.addInitScript((baseUrl) => {
      localStorage.setItem('tylina.locale', 'en')
      const request = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input.toString(), location.href)
        if (url.origin === 'https://custom-provider.example') return request(new URL(`recovery${url.pathname}`, baseUrl), init)
        return request(input, init)
      }
    }, api.baseUrl)
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, 'https://custom-provider.example', { model: 'custom-model' })
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    const send = page.getByRole('button', { name: 'Send', exact: true })
    const stop = page.getByRole('button', { name: 'Stop', exact: true })
    const alert = page.getByRole('complementary', { name: 'Agent', exact: true }).getByRole('alert')
    await prompt.fill('Edit once, then wait for review.')
    await send.click()
    await expect.poll(() => api.requests.length).toBe(3)
    await expect.poll(() => savedMain(page)).toBe(contents)
    await prompt.fill('Keep my next draft.')
    await stop.click()
    await expect(stop).not.toBeVisible()
    await expect.poll(() => api.cancelled()).toBe(true)
    await expect(prompt).toHaveValue('Keep my next draft.')
    await prompt.fill('Continue after reviewing the edit.')
    await send.click()
    await expect(page.getByText('Recovered response 2.', { exact: true })).toBeVisible()
    await expect(stop).not.toBeVisible()
    expect(api.requests).toHaveLength(4)
    api.failNext(503)
    await prompt.fill('Continue after a temporary API failure.')
    await send.click()
    await expect(alert).toContainText('HTTP 503')
    await prompt.fill('Preserve this composer draft.')
    await page.getByRole('button', { name: 'Send again', exact: true }).click()
    await expect(page.getByText('Recovered response 3.', { exact: true })).toBeVisible()
    await expect(prompt).toHaveValue('Preserve this composer draft.')
    await expect(stop).not.toBeVisible()
    api.stallNext()
    await send.click()
    await expect.poll(() => api.requests.length).toBe(7)
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
    await expect(alert).toContainText('interrupted')
    expect(api.requests).toHaveLength(7)
    await expect.poll(() => savedMain(page)).toBe(contents)
    await prompt.fill('Explicitly continue the interrupted conversation.')
    await send.click()
    await expect(page.getByText('Recovered response 4.', { exact: true })).toBeVisible()
    await expect(stop).not.toBeVisible()
    expect(api.requests).toHaveLength(8)
    const history = api.requests.at(-1)!.body.messages
    expect(history.flatMap((message: any) => message.tool_calls ?? []).filter((call: any) => call.function.name === 'write')).toHaveLength(1)
    expect(await savedMain(page)).toBe(contents)
    await expect(page.getByTestId('external-edit-transition-box')).toHaveCount(0)
  } finally { await api.close() }
})
