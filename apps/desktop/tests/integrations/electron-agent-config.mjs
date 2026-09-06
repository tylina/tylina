import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-agent-config-')))
const userData = join(directory, 'app-data')
await mkdir(join(userData, 'v1'), { recursive: true })
await writeFile(join(userData, 'v1/agents.json'), JSON.stringify({ version: 1, agents: [{
  id: 'configured-layout', name: 'Config Fixture', command: process.execPath,
  args: [join(root, 'apps/desktop/tests/fixtures/acp-config-agent.mjs')]
}] }))
const env = { ...process.env, TYLINA_USER_DATA_DIR: userData,
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release', process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist') }
delete env.ELECTRON_RUN_AS_NODE
let application
try {
  application = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'apps/desktop')], env, timeout: 60_000 })
  const page = await application.firstWindow()
  page.setDefaultTimeout(15_000)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await page.evaluate(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.workspaceAgent.preferredAgentId', 'configured-layout')
  })
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await application.evaluate(({ Menu, BrowserWindow }) => {
    const flatten = (items) => items.flatMap((item) => [item, ...(item.submenu ? flatten(item.submenu.items) : [])])
    const item = flatten(Menu.getApplicationMenu().items).find((item) => item.label === 'Agent')
    if (!item) throw new Error('Agent menu item was not found')
    item.click(item, BrowserWindow.getFocusedWindow(), {})
  })
  const config = page.locator('.workspaceAgentSessionConfigSummary')
  await expect(config).toBeVisible({ timeout: 30_000 })
  const handle = page.locator('.workspaceAgentDockResizeHandle')
  const bounds = await handle.boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 100)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 170, bounds.y + 100, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await page.locator('.workspaceAgentDock').boundingBox()).width).toBeLessThanOrEqual(320)
  await config.click()
  await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption('model-b')
  await page.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption('max')
  await expect(config).toContainText('Document model B · Max')
  expect(await page.locator('.workspaceAgentSessionConfigText strong').evaluateAll((labels) =>
    labels.every((label) => label.scrollWidth <= label.clientWidth))).toBe(true)
  await page.screenshot({ path: join(root, '.benchmarks/electron-agent-config-narrow.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(config).toBeFocused()
  await expect(page.locator('.workspaceAgentSessionConfigPopover')).not.toBeVisible()
  console.log('PASS Electron: real ACP config changes, narrow dock labels, screenshot and Escape focus restoration')
} catch (error) {
  await (await application?.firstWindow())?.screenshot({ path: join(root, '.benchmarks/electron-agent-config-failure.png') }).catch(() => undefined)
  throw error
} finally { await application?.close(); await rm(directory, { recursive: true, force: true }) }
