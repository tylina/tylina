import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-history-window-'))
const main = join(temporary, 'main.typ')
await writeFile(main, 'The original desktop version.')
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  await expect(page).toHaveTitle('main.typ')
  const save = () => app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu().items.flatMap((menu) => menu.submenu?.items ?? []).find((item) => item.label === 'Save')
    if (!item?.enabled) throw new Error('The native Save command is unavailable')
    item.click()
  })
  const chrome = page.locator('.documentChromeSurface')
  const reveal = async () => {
    const bounds = await chrome.boundingBox()
    await page.mouse.move(bounds.x + bounds.width - 20, bounds.y + 20)
    await expect(chrome).toHaveAttribute('data-titlebar-revealed', 'true')
  }
  await reveal()
  await page.locator('.historyButton').click()
  const dialog = page.getByRole('dialog', { name: 'Version History', exact: true })
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(1)
  expect(await readFile(main, 'utf8')).toBe('The original desktop version.')
  await page.keyboard.press('Escape')
  await expect(page.locator('.historyButton')).toBeFocused()
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('tylina.display.split-view').click())
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('The updated desktop version.')
  await save()
  await expect.poll(() => readFile(main, 'utf8')).toBe('The updated desktop version.')
  await reveal()
  await page.locator('.historyButton').click()
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(2)
  await dialog.locator('.workspaceHistoryVersions > button').first().click()
  await expect(dialog.locator('.workspaceHistoryVisualChangeBox[data-tone="removed"]').first()).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: join(root, '.benchmarks/electron-history.png') })
  await dialog.getByRole('tab', { name: 'Source diff', exact: true }).click()
  await expect(dialog.locator('.workspaceHistoryDiff [data-kind="removed"]')).toContainText('The original desktop version.')
  await expect(dialog.locator('.workspaceHistoryDiff [data-kind="added"]')).toContainText('The updated desktop version.')
  await expect(dialog.locator('.workspaceHistoryDiff')).toBeInViewport()
  await page.screenshot({ path: join(root, '.benchmarks/electron-history-source.png') })
  expect(await readFile(main, 'utf8')).toBe('The updated desktop version.')
  await dialog.locator('.workspaceHistoryVersions > button').last().click()
  await dialog.getByRole('button', { name: 'Restore this version' }).click()
  await expect(dialog.locator('.workspaceHistoryVersions > button')).toHaveCount(3)
  await page.keyboard.press('Escape')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await save()
  await expect.poll(() => readFile(main, 'utf8')).toBe('The original desktop version.')
  await page.keyboard.press('ControlOrMeta+Z')
  await save()
  await expect.poll(() => readFile(main, 'utf8')).toBe('The updated desktop version.')
  console.log('PASS: native history button, focus, real visual diff, durable restore checkpoint and Undo')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
