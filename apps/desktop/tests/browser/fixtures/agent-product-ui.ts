import { expect, type Page } from '@playwright/test'
import { webMenuAction } from '../helpers'

export async function configureAgent(page: Page, baseUrl: string, { images = false, model = 'fixture-model' }: { images?: boolean; model?: string } = {}) {
  const trigger = page.getByRole('button', { name: 'Settings', exact: true })
  if (await trigger.isVisible()) await trigger.click()
  else await webMenuAction(page, 'File', 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.locator('[data-settings-category="agent"]').click()
  await settings.getByRole('button', { name: 'Add connection', exact: true }).click()
  await settings.getByLabel('Connection name', { exact: true }).fill('Browser model')
  await settings.getByLabel('API base URL', { exact: true }).fill(baseUrl)
  await settings.getByLabel('API key', { exact: true }).fill('test-user-key')
  await settings.getByRole('button', { name: 'Load models', exact: true }).click()
  await expect(settings.getByRole('combobox', { name: 'Model', exact: true })).toHaveValue(model)
  if (images) await settings.getByLabel('This model supports images', { exact: true }).check()
  await settings.getByRole('button', { name: 'Save connection', exact: true }).click()
  await expect(settings.getByLabel('API key', { exact: true })).not.toBeVisible()
  await settings.getByRole('radio', { name: 'Default connection: Browser model', exact: true }).check()
  return settings
}
