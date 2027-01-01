import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

test('typography settings update live and persist without changing Source', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const source = '= Typography preferences\n\nThe source stays untouched.'
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({
    name: 'typography.typ',
    mimeType: 'text/plain',
    buffer: Buffer.from(source)
  })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  await expect.poll(() => savedMain(page)).toBe(source)

  const split = page.getByRole('button', { name: 'Split', exact: true })
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  const sourceEditor = page.getByTestId('monaco-source-editor').locator('.monaco-editor')
  const sourceLines = sourceEditor.locator('.view-lines')
  const sourceEditorHandle = await sourceEditor.elementHandle()
  await expect(sourceLines).toBeVisible()

  const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
  if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
  await expect(prompt).toBeVisible()

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('button', { name: 'Editing & Input', exact: true }).click()
  const family = settings.getByLabel('Source font family', { exact: true })
  await family.click()
  await family.selectText()
  await page.keyboard.type('C')
  await expect(family).toBeFocused()
  await page.keyboard.type('ascadia Mono, monospace')
  await expect(family).toHaveValue('Cascadia Mono, monospace')
  await settings.getByLabel('Source font size', { exact: true }).fill('18')
  await settings.getByLabel('Agent message and prompt size', { exact: true }).fill('17')
  await settings.locator('.appSettingsClose').click()

  await expect.poll(() => sourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Mono'), size: '18px' })
  await expect(prompt).toHaveCSS('font-size', '17px')
  expect(await sourceEditorHandle!.evaluate((node) => node.isConnected)).toBe(true)
  expect(await savedMain(page)).toBe(source)

  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  expect(await savedMain(page)).toBe(source)
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  const reloadedSourceLines = page.getByTestId('monaco-source-editor').locator('.monaco-editor .view-lines')
  await expect.poll(() => reloadedSourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Mono'), size: '18px' })

  const reloadedPrompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
  if (!await reloadedPrompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
  await expect(reloadedPrompt).toHaveCSS('font-size', '17px')

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const reloadedSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await reloadedSettings.getByRole('button', { name: 'Editing & Input', exact: true }).click()
  await reloadedSettings.getByLabel('Source font size', { exact: true }).fill('13')
  await reloadedSettings.getByLabel('Agent message and prompt size', { exact: true }).fill('11')
  await reloadedSettings.locator('.appSettingsClose').click()
  await expect.poll(() => reloadedSourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Mono'), size: '13px' })
  await expect(reloadedPrompt).toHaveCSS('font-size', '11px')
  expect(await savedMain(page)).toBe(source)

  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  const resetSourceLines = page.getByTestId('monaco-source-editor').locator('.monaco-editor .view-lines')
  await expect.poll(() => resetSourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Mono'), size: '13px' })
  const resetPrompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
  if (!await resetPrompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
  await expect(resetPrompt).toHaveCSS('font-size', '11px')

  // A fresh BrowserHost starts at defaults. Returning the last custom field to
  // that same value must still acknowledge the renderer and update storage.
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const resetSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await resetSettings.getByRole('button', { name: 'Editing & Input', exact: true }).click()
  await resetSettings.getByLabel('Source font family', { exact: true }).fill(
    '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace'
  )
  await resetSettings.locator('.appSettingsClose').click()
  await expect.poll(() => resetSourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Code'), size: '13px' })
  await expect(resetPrompt).toHaveCSS('font-size', '11px')

  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  const defaultSourceLines = page.getByTestId('monaco-source-editor').locator('.monaco-editor .view-lines')
  await expect.poll(() => defaultSourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Code'), size: '13px' })
  const defaultPrompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
  if (!await defaultPrompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
  await expect(defaultPrompt).toHaveCSS('font-size', '11px')
  expect(await savedMain(page)).toBe(source)
  expect(errors).toEqual([])
})
