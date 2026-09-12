import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-editor-settings-'))
const userData = join(temporary, 'user-data')
const main = join(temporary, 'main.typ')
const source = '#let html_api = html\n#let accessibility_api = pdf.header-cell\n= Persistent editor settings\n\nThe source stays untouched.'
const env = {
  ...process.env,
  TYLINA_USER_DATA_DIR: userData,
  TYLINA_TINYMIST_SIDECAR: join(root, 'artifacts/native', `tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`)
}
delete env.ELECTRON_RUN_AS_NODE
delete env.TYLINA_TINYMIST_LSP_COMMAND
await writeFile(main, source)

let application
try {
  application = await launchEditor()
  let page = await application.firstWindow()
  page.setDefaultTimeout(30_000)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'first-render-failed', { timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  await ensureSplitView(page)
  const prompt = await ensureAgentPrompt(page, application)

  await openSettings(page, application, 'Editing & Input')
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const settingsFontSize = await settings.locator('.appSettingsSearch input').evaluate((input) => getComputedStyle(input).fontSize)
  await settings.getByLabel('Source font family', { exact: true }).fill('Cascadia Mono, monospace')
  await settings.getByLabel('Source font size', { exact: true }).fill('18')
  await settings.getByLabel('Agent message and prompt size', { exact: true }).fill('17')
  await expect(settings.locator('.appSettingsSearch input')).toHaveCSS('font-size', settingsFontSize)
  await settings.locator('.appSettingsClose').click()
  await expectTypography(page, prompt, '18px', '17px')

  await application.evaluate(({ Menu, BrowserWindow }) => {
    const flatten = (items) => items.flatMap((item) => [item, ...(item.submenu ? flatten(item.submenu.items) : [])])
    const item = flatten(Menu.getApplicationMenu().items).find((candidate) => candidate.label === 'New Terminal')
    if (!item) throw new Error('New Terminal menu item missing')
    item.click(item, BrowserWindow.getFocusedWindow(), {})
  })
  const terminal = page.locator('.workspaceTerminalSurface[data-active="true"] .xterm')
  await expect(terminal).toBeVisible()
  const terminalHandle = await terminal.elementHandle()
  await openSettings(page, application, 'General')
  const scaleSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await scaleSettings.getByLabel('Interface text size', { exact: true }).selectOption('1.25')
  await expect(scaleSettings.locator('.appSettingsSearch input')).toHaveCSS('font-size', `${parseFloat(settingsFontSize) * 1.25}px`)
  await scaleSettings.locator('.appSettingsClose').click()
  await expectTypography(page, prompt, '22.5px', '21.25px')
  expect(await terminalHandle.evaluate((node) => node.isConnected)).toBe(true)
  await expect(terminal.locator('.xterm-char-measure-element').first()).toHaveCSS('font-size', '16.25px')

  await openSettings(page, application, 'Advanced')
  const advancedSettings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const html = advancedSettings.getByRole('switch', { name: 'HTML export (experimental)', exact: true })
  const accessibility = advancedSettings.getByRole('switch', { name: 'Accessibility extras (experimental)', exact: true })
  await expect(html).toHaveAttribute('aria-checked', 'false')
  await expect(accessibility).toHaveAttribute('aria-checked', 'false')
  await html.click()
  await accessibility.click()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect(page.locator('.typst-doc')).toBeVisible()

  await accessibility.click()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'failed', { timeout: 60_000 })
  await expect(page.locator('.typst-doc')).toBeVisible()
  expect(await readFile(main, 'utf8')).toBe(source)
  await accessibility.click()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect(accessibility).toHaveAttribute('aria-checked', 'true')
  await advancedSettings.locator('.appSettingsClose').click()

  await application.close()
  application = await launchEditor()
  page = await application.firstWindow()
  page.setDefaultTimeout(30_000)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await expect(page.locator('.typst-doc')).toBeVisible()
  await ensureSplitView(page)
  const reloadedPrompt = await ensureAgentPrompt(page, application)
  await expectTypography(page, reloadedPrompt, '22.5px', '21.25px')

  await openSettings(page, application, 'Advanced')
  const reloadedAdvanced = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect(reloadedAdvanced.getByRole('switch', { name: 'HTML export (experimental)', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(reloadedAdvanced.getByRole('switch', { name: 'Accessibility extras (experimental)', exact: true })).toHaveAttribute('aria-checked', 'true')
  expect(await readFile(main, 'utf8')).toBe(source)
  console.log('PASS: Electron settings update live, preserve Source, and survive a full app restart')
} finally {
  await application?.close()
  await rm(temporary, { recursive: true, force: true })
}

function launchEditor() {
  return electron.launch({
    timeout: 60_000,
    executablePath: electronPath,
    args: [join(root, 'apps/desktop'), main],
    env
  })
}

async function ensureSplitView(page) {
  const split = page.locator('.modeButton')
  if (await split.getAttribute('aria-pressed') !== 'true') await split.click()
  await expect(page.getByTestId('monaco-source-editor')).toBeVisible()
}

async function ensureAgentPrompt(page, app) {
  const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
  if (!await prompt.isVisible()) {
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const flatten = (items) => items.flatMap((item) => [item, ...(item.submenu ? flatten(item.submenu.items) : [])])
      const item = flatten(Menu.getApplicationMenu().items).find((candidate) => candidate.label === 'Agent Task…')
      if (!item) throw new Error('Agent Task menu item missing')
      item.click(item, BrowserWindow.getFocusedWindow(), {})
    })
  }
  await expect(prompt).toBeVisible()
  return prompt
}

async function openSettings(page, app, category) {
  if (await page.getByRole('dialog', { name: 'Settings', exact: true }).count() === 0) {
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const flatten = (items) => items.flatMap((item) => [item, ...(item.submenu ? flatten(item.submenu.items) : [])])
      const item = flatten(Menu.getApplicationMenu().items).find((candidate) => candidate.label === 'Settings…')
      if (!item) throw new Error('Settings menu item missing')
      item.click(item, BrowserWindow.getFocusedWindow(), {})
    })
  }
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  await dialog.getByRole('button', { name: category, exact: true }).click()
}

async function expectTypography(page, prompt, sourceSize, aiSize) {
  const sourceLines = page.getByTestId('monaco-source-editor').locator('.monaco-editor .view-lines')
  await expect.poll(() => sourceLines.evaluate((element) => ({
    family: getComputedStyle(element).fontFamily,
    size: getComputedStyle(element).fontSize
  }))).toMatchObject({ family: expect.stringContaining('Cascadia Mono'), size: sourceSize })
  await expect(prompt).toHaveCSS('font-size', aiSize)
}
