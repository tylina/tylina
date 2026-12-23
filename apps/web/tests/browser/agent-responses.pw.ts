import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { savedMain, webMenuAction } from './helpers'

test('the browser Agent selects Responses, runs a real tool and restores its opaque continuation after reload', async ({ page }) => {
  test.setTimeout(120_000)
  const api = await startAgentApi()
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const original = await savedMain(page)
    const settings = await configureAgent(page, `${api.baseUrl}responses/`, { apiProtocol: 'responses' })
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    const send = page.getByRole('button', { name: 'Send', exact: true })
    await prompt.fill('Read the current document without modifying it.')
    await send.click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText('I read the document.', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    await expect(agent.getByRole('alert')).toHaveCount(0)
    expect(api.requests).toHaveLength(2)
    expect(api.requests.every((entry) => entry.path.endsWith('/responses') && entry.body.store === false)).toBe(true)
    expect(api.requests[1].body.input).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'reasoning', id: 'rs-fixture', encrypted_content: 'opaque-browser-fixture' }),
      expect.objectContaining({ type: 'function_call', call_id: 'call-read', name: 'read' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call-read', output: expect.any(String) })
    ]))
    await expect(agent).not.toContainText('opaque-browser-fixture')
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
    await expect(agent.getByText('I read the document.', { exact: true })).toBeVisible()
    await prompt.fill('Continue without modifying the document.')
    await send.click()
    await expect(agent.getByText('I continued the conversation.', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    expect(api.requests).toHaveLength(3)
    // Saved reasoning and read receipt survived the real Pi journal restore.
    expect(api.requests[2].body.input).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'reasoning', encrypted_content: 'opaque-browser-fixture' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call-read' })
    ]))
    // Replacing only the key keeps the saved slot and ordinary history but
    // must not forward opaque items issued under the previous credential.
    const trigger = page.getByRole('button', { name: 'Settings', exact: true })
    if (await trigger.isVisible()) await trigger.click()
    else await webMenuAction(page, 'File', 'Settings')
    const replacement = page.getByRole('dialog', { name: 'Settings', exact: true })
    await replacement.locator('[data-settings-category="agent"]').click()
    await replacement.getByRole('button', { name: 'Edit connection: Browser model', exact: true }).click()
    await replacement.getByLabel('API key', { exact: true }).fill('replacement-test-key')
    await replacement.getByRole('button', { name: 'Save connection', exact: true }).click()
    await expect(replacement.getByLabel('API key', { exact: true })).not.toBeVisible()
    await replacement.locator('.appSettingsClose').click()
    if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
    await prompt.fill('Continue with this connection.')
    await send.click()
    await expect(agent.getByText('I continued with the replacement credential.', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    expect(api.requests).toHaveLength(4)
    const afterReplacement = api.requests[3]
    expect(afterReplacement.headers.authorization).toBe('Bearer replacement-test-key')
    for (const value of ['opaque-browser-fixture', 'rs-fixture', 'fc-fixture', 'msg-1', 'msg-2']) {
      expect(JSON.stringify(afterReplacement.body)).not.toContain(value)
    }
    expect(afterReplacement.body.input).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'assistant', content: 'I read the document.' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call-read' })
    ]))
    expect(await savedMain(page)).toBe(original)
    await expect(agent).not.toContainText('opaque-browser-fixture')
  } finally { await api.close() }
})
