import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

test('interface text scale reaches the whole editor and restores 100% on narrow screens', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
  })
  await page.goto('./')

  const source = '= Interface text scale\n\nThe source stays untouched.'
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({
    name: 'interface-scale.typ',
    mimeType: 'text/plain',
    buffer: Buffer.from(source)
  })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  await expect.poll(() => savedMain(page)).toBe(source)

  const split = page.getByRole('button', { name: 'Split', exact: true })
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
  if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
  await expect(prompt).toBeVisible()

  const sidebar = page.getByTestId('workspace-sidebar')
  if (!await sidebar.isVisible()) {
    await page.locator('#web-toolbar').getByRole('button', { name: 'Sidebar', exact: true }).click()
  }
  await expect(sidebar).toBeVisible()
  await expect(sidebar.locator('.workspaceFileButton').filter({ hasText: 'interface-scale.typ' })).toBeVisible()

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const scale = settings.getByLabel('Interface text size', { exact: true })
  await expect(scale).toHaveValue('1')
  await assertTextSizes(page, 1)

  await scale.selectOption('1.25')
  await expect.poll(() => readScale(page)).toBe(1.25)
  await assertTextSizes(page, 1.25)

  await scale.selectOption('1.5')
  await expect.poll(() => readScale(page)).toBe(1.5)
  await assertTextSizes(page, 1.5)
  await expect(settings.locator('.appSettingsNavigation > button').first()).toHaveCSS('min-height', '51px')
  await expect(sidebar.locator('.workspaceFileButton').filter({ hasText: 'interface-scale.typ' })).toHaveCSS('min-height', '39px')
  await expect(page.locator('.workspaceAgentSend')).toHaveCSS('height', '42px')
  await page.screenshot({ path: '../../.benchmarks/web-ui-text-scale-150-settings.png' })
  await settings.locator('.appSettingsClose').click()

  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  expect(await savedMain(page)).toBe(source)
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
  await expect(prompt).toBeVisible()
  if (!await sidebar.isVisible()) {
    await page.locator('#web-toolbar').getByRole('button', { name: 'Sidebar', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const reloadedSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const reloadedScale = reloadedSettings.getByLabel('Interface text size', { exact: true })
  await expect(reloadedScale).toHaveValue('1.5')
  await expect.poll(() => readScale(page)).toBe(1.5)
  await assertTextSizes(page, 1.5)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => reloadedSettings.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.screenshot({ path: '../../.benchmarks/web-ui-text-scale-narrow-150-settings.png' })

  await reloadedScale.selectOption('1')
  await expect.poll(() => readScale(page)).toBe(1)
  await expect(reloadedSettings.locator('.appSettingsHeader h1')).toHaveCSS('font-size', '14px')
  await page.screenshot({ path: '../../.benchmarks/web-ui-text-scale-narrow-100-settings.png' })
  await reloadedSettings.locator('.appSettingsClose').click()

  expect(await savedMain(page)).toBe(source)
  expect(errors).toEqual([])
})

async function readScale(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--tylina-ui-scale')
  ))
}

async function assertTextSizes(page: import('@playwright/test').Page, scale: number): Promise<void> {
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const sizes = await page.evaluate(() => {
    const size = (selector: string): number => {
      const element = document.querySelector<HTMLElement>(selector)
      if (!element) throw new Error(`Missing text size target: ${selector}`)
      return Number.parseFloat(getComputedStyle(element).fontSize)
    }
    return {
      menu: size('#web-toolbar .web-full-menu .web-menu > button'),
      settings: size('.appSettingsHeader h1'),
      sidebar: size('.workspaceFileButton .workspaceFileName'),
      source: size('[data-testid="monaco-source-editor"] .monaco-editor .view-lines'),
      agent: size('[aria-label="Ask the Agent to work in this document…"]')
    }
  })
  await expect(settings).toBeVisible()
  for (const [key, base] of Object.entries({
    menu: 12,
    settings: 14,
    sidebar: 12,
    source: 13,
    agent: 11
  })) {
    expect(Math.abs(sizes[key as keyof typeof sizes] - base * scale), `${key} font size at ${scale * 100}%`)
      .toBeLessThan(0.75)
  }
}
