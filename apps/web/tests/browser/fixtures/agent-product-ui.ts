import { expect, type Page } from '@playwright/test'
import { webMenuAction } from '../helpers'

export interface ConfigureAgentOptions {
  apiKey?: string
  images?: boolean
  model?: string
  name?: string
  apiProtocol?: 'chat-completions' | 'responses'
}

export async function configureAgent(
  page: Page,
  baseUrl: string,
  {
    apiKey = 'test-user-key',
    images,
    model = 'fixture-model',
    name = 'Browser model',
    apiProtocol
  }: ConfigureAgentOptions = {}
) {
  const trigger = page.getByRole('button', { name: 'Settings', exact: true })
  if (await trigger.isVisible()) await trigger.click()
  else await webMenuAction(page, 'File', 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.locator('[data-settings-category="agent"]').click()
  await settings.getByRole('button', { name: 'Add connection', exact: true }).click()
  await settings.getByLabel('Connection name', { exact: true }).fill(name)
  await settings.getByLabel('API base URL', { exact: true }).fill(baseUrl)
  await settings.getByLabel('API key', { exact: true }).fill(apiKey)
  if (apiProtocol) {
    const protocol = settings.getByRole('combobox', { name: 'API protocol', exact: true })
    await expect(protocol).toBeVisible({ timeout: 15_000 })
    await protocol.selectOption(apiProtocol)
    await expect(protocol).toHaveValue(apiProtocol)
  }
  await settings.getByRole('button', { name: 'Load models', exact: true }).click()
  const modelInput = settings.getByRole('combobox', { name: 'Model', exact: true })
  await modelInput.selectOption(model)
  await expect(modelInput).toHaveValue(model)
  const imageInput = settings.getByLabel('Let the Agent view page previews', {
    exact: true
  })
  if (images === true) await imageInput.check()
  else if (images === false) await imageInput.uncheck()
  else await expect(imageInput).toBeChecked()
  await settings.getByRole('button', { name: 'Save connection', exact: true }).click()
  await expect(settings.getByLabel('API key', { exact: true })).not.toBeVisible()
  const defaultConnection = settings.getByRole('radio', {
    name: `Default connection: ${name}`,
    exact: true
  })
  // A missing saved connection is setup failure, not a live-model timeout.
  // Keep this bound independent from the longer Agent completion budget.
  await expect(defaultConnection).toBeVisible({ timeout: 15_000 })
  await defaultConnection.check({ timeout: 15_000 })
  return settings
}
