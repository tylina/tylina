import { expect, test } from '@playwright/test'
import { chooseBrowserAgentConnection, savedMain, webMenuAction } from './helpers'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
  })
  await page.goto('./')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

test('mobile panels preserve the document width and expose every toolbar action without clipping', async ({ page }) => {
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.insertText('Phone notes.')
  await expect.poll(() => savedMain(page)).toBe('Phone notes.')
  const toolbar = page.locator('#web-toolbar')
  const agent = toolbar.getByRole('button', { name: 'Agent', exact: true })
  await agent.tap()
  const dock = page.locator('.workspaceAgentDockFrame')
  await expect(dock).toBeVisible()
  await expect.poll(async () => (await dock.boundingBox())!.width).toBeGreaterThan(386)
  const before = (await page.locator('.editorShell').boundingBox())!
  for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    const panel = (await dock.boundingBox())!
    expect(panel.width).toBeCloseTo(viewport.width, 0)
    expect(panel.y).toBeGreaterThanOrEqual(44)
    expect(panel.y + panel.height).toBeLessThanOrEqual(viewport.height + 1)
    for (const name of ['Agent', 'Sidebar', 'More']) {
      const button = toolbar.getByRole('button', { name, exact: true })
      await expect(button).toBeVisible()
      const bounds = (await button.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '../../.benchmarks/mobile-agent-sheet.png' })
  await agent.tap()
  await expect(dock).toBeHidden()
  await expect(agent).toBeFocused()
  await toolbar.getByRole('button', { name: 'Sidebar', exact: true }).tap()
  const sidebar = page.getByTestId('workspace-sidebar')
  await expect(sidebar).toBeVisible()
  const header = sidebar.locator('.workspaceSidebarHeader')
  await expect(header.locator('.workspaceSidebarDrawerClose')).toBeVisible()
  for (const width of [320, 390, 844]) {
    await page.setViewportSize({ width, height: 844 })
    const closeBounds = (await header.locator('.workspaceSidebarDrawerClose').boundingBox())!
    const searchBounds = (await header.locator('[data-sidebar-icon="search"]').boundingBox())!
    expect(closeBounds.y + closeBounds.height / 2).toBeCloseTo(searchBounds.y + searchBounds.height / 2, 0)
    const closeIcon = (await header.locator('.workspaceSidebarDrawerClose svg').boundingBox())!
    const searchIcon = (await header.locator('[data-sidebar-icon="search"] svg').boundingBox())!
    expect(closeIcon.y + closeIcon.height / 2).toBeCloseTo(searchIcon.y + searchIcon.height / 2, 0)
    expect(closeIcon.x + closeIcon.width / 2).toBeCloseTo(closeBounds.x + closeBounds.width / 2, 0)
    expect(closeBounds.x).toBeGreaterThanOrEqual(searchBounds.x + searchBounds.width)
    const headerBounds = (await header.boundingBox())!
    expect(closeBounds.x + closeBounds.width).toBeLessThanOrEqual(headerBounds.x + headerBounds.width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await sidebar.boundingBox())!.width).toBeGreaterThan(280)
  expect((await page.locator('.editorShell').boundingBox())!.width).toBeCloseTo(before.width, 0)
  await page.screenshot({ path: '../../.benchmarks/mobile-workspace-drawer.png' })
  await page.touchscreen.tap(382, 200)
  await expect(sidebar).toBeHidden()
  await toolbar.getByRole('button', { name: 'Sidebar', exact: true }).tap()
  await header.locator('.workspaceSidebarDrawerClose').tap()
  await expect(sidebar).toBeHidden()
  await expect(toolbar.getByRole('button', { name: 'Sidebar', exact: true })).toBeFocused()
  await toolbar.getByRole('button', { name: 'Sidebar', exact: true }).tap()
  await page.keyboard.press('Escape')
  await expect(sidebar).toBeHidden()
  await expect(toolbar.getByRole('button', { name: 'Sidebar', exact: true })).toBeFocused()
  await toolbar.getByRole('button', { name: 'More', exact: true }).tap()
  for (const name of ['Split View', 'Slides Mode']) {
    await expect(page.getByRole('menuitemcheckbox', { name, exact: true })).toBeVisible()
  }
  for (const name of ['Presenter Mode', 'Version History', 'Settings']) {
    await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible()
  }
  await page.screenshot({ path: '../../.benchmarks/mobile-more-menu.png' })
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).tap()
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(toolbar.getByRole('button', { name: 'More', exact: true })).toBeFocused()
  expect(await savedMain(page)).toBe('Phone notes.')
})

test('mobile Agent connections and session settings stay usable through editing and reload', async ({ page }) => {
  test.setTimeout(120_000)
  const api = await startAgentApi()
  api.setModels(['deepseek-v4-flash', 'deepseek-v4-pro'])
  try {
    await page.route('https://api.deepseek.com/**', async (route) => {
      const url = new URL(route.request().url())
      const response = await route.fetch({ url: new URL(`workspace${url.pathname}`, api.baseUrl).href })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': new URL(page.url()).origin } })
    })
    const settings = await configureAgent(page, 'https://api.deepseek.com', { model: 'deepseek-v4-flash' })
    expect(await settings.evaluate((element) => element.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: '../../.benchmarks/mobile-agent-connections.png' })
    await settings.locator('.appSettingsClose').tap()
    await page.locator('#web-toolbar').getByRole('button', { name: 'Agent', exact: true }).tap()
    await chooseBrowserAgentConnection(page)
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    await page.locator('.workspaceAgentSessionConfigSummary').tap()
    await expect(page.getByRole('combobox', { name: 'Agent harness', exact: true })).toHaveCount(0)
    await page.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption('max')
    await page.screenshot({ path: '../../.benchmarks/mobile-agent-session-settings.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(prompt).toBeVisible()
    await prompt.fill('Edit this document from my phone.')
    await page.getByRole('button', { name: 'Send', exact: true }).tap()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    const finalAnswer = agent.getByText(
      'The workspace was updated and compiled successfully.',
      { exact: true }
    )
    await expect(finalAnswer).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toBe('= Browser Agent\n\nEdited through the real workspace. 中文。\n')
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await prompt.isVisible()) await page.locator('#web-toolbar .agentButton').tap()
    await expect(finalAnswer).toHaveCount(1)
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await page.locator('.workspaceAgentSessionConfigSummary').tap()
    await expect(page.getByRole('combobox', { name: 'Reasoning effort', exact: true })).toHaveValue('max')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 420 })
    await prompt.focus()
    const bounds = (await prompt.boundingBox())!
    expect(bounds.y).toBeGreaterThanOrEqual(44)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(420)
    await page.screenshot({ path: '../../.benchmarks/mobile-agent-short-viewport.png' })
    await page.locator('.workspaceAgentSessionConfigSummary').tap()
    await expect(page.locator('.workspaceAgentSessionConfigPopover')).toBeInViewport({ ratio: 1 })
    await page.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption('none')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.screenshot({ path: '../../.benchmarks/mobile-agent-settings-short-dark.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(prompt).toBeVisible()
    await page.locator('.workspaceAgentSessionConfigSummary').tap()
    await page.locator('#web-toolbar .agentButton').evaluate((button) => (button as HTMLButtonElement).click())
    await expect(page.locator('.workspaceAgentSessionConfigPopover')).toHaveCount(0)
    await expect(page.locator('.workspaceAgentSessionConfigBackdrop')).toHaveCount(0)
    await expect(page.locator('.workspaceAgentDockFrame')).toBeHidden()
    await expect(page.locator('#web-toolbar .agentButton')).toBeFocused()
  } finally { await api.close() }
})

test('mobile connection forms fit short viewports and retain edited preferences', async ({ page }) => {
  const api = await startAgentApi()
  api.setModels(['phone-model', 'phone-model-pro'])
  try {
    const settings = await configureAgent(page, api.baseUrl, { model: 'phone-model' })
    await settings.getByRole('button', { name: 'Edit connection: Browser model', exact: true }).tap()
    for (const viewport of [{ width: 320, height: 360 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport)
      await page.screenshot({ path: `../../.benchmarks/mobile-connection-form-${viewport.width}.png` })
      const bounds = (await settings.locator('.appSettingsWindow').boundingBox())!
      expect(bounds.y).toBeGreaterThanOrEqual(0)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height)
      expect(await settings.evaluate((element) => element.scrollWidth <= innerWidth)).toBe(true)
      const key = settings.getByLabel('API key', { exact: true })
      await key.tap()
      await expect(key).toBeInViewport({ ratio: 1 })
      expect(await key.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16)
      await page.screenshot({ path: `../../.benchmarks/mobile-connection-key-${viewport.width}.png` })
      const save = settings.getByRole('button', { name: 'Save connection', exact: true })
      await save.scrollIntoViewIfNeeded()
      await expect(save).toBeInViewport({ ratio: 1 })
      expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(36)
    }
    await settings.getByRole('button', { name: 'Load models', exact: true }).tap()
    await settings.getByRole('combobox', { name: 'Model', exact: true }).selectOption('phone-model-pro')
    await settings.getByRole('combobox', { name: 'Thinking', exact: true }).selectOption('enabled')
    await settings.getByRole('combobox', { name: 'Remember API key', exact: true }).selectOption('browser')
    await settings.getByLabel('Let the Agent view page previews', { exact: true }).check()
    await settings.getByRole('button', { name: 'Save connection', exact: true }).tap()
    await expect(settings.getByLabel('API key', { exact: true })).toBeHidden()
    await settings.locator('.appSettingsClose').tap()
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await webMenuAction(page, 'File', 'Settings')
    await settings.locator('[data-settings-category="agent"]').tap()
    await settings.getByRole('button', { name: 'Edit connection: Browser model', exact: true }).tap()
    await expect(settings.getByRole('combobox', { name: 'Model', exact: true })).toHaveValue('phone-model-pro')
    await expect(settings.getByRole('combobox', { name: 'Thinking', exact: true })).toHaveValue('enabled')
    await expect(settings.getByRole('combobox', { name: 'Remember API key', exact: true })).toHaveValue('browser')
    await expect(settings.getByLabel('Let the Agent view page previews', { exact: true })).toBeChecked()
    await expect(settings.getByLabel('API key', { exact: true })).toHaveValue('')
    await settings.getByRole('button', { name: 'Cancel', exact: true }).tap()
    await expect(settings.getByRole('button', { name: 'Edit connection: Browser model', exact: true })).toBeFocused()
    await settings.locator('.appSettingsClose').tap()
    await expect(settings).toBeHidden()
  } finally { await api.close() }
})
