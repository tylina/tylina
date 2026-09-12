import { expect, test } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'
import { REPOSITORY_EXAMPLES } from '../../../../packages/editor/src/workspace/repository-examples'

test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en')) })

test('repository icon is discoverable and the example picker keeps focus and fits narrow screens', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Sidebar', exact: true }).click()
  const library = page.locator('[data-sidebar-view-toggle]')
  if (await library.getAttribute('aria-label') !== 'Workspaces') await library.click()
  const opener = page.getByRole('button', { name: 'Open from GitHub / GitLab…', exact: true })
  await expect(opener).toBeVisible()
  await expect(opener).toHaveCSS('opacity', '1')
  await opener.click()
  const dialog = page.getByRole('dialog', { name: 'Open a workspace', exact: true })
  const address = dialog.getByLabel('Repository or workspace URL')
  await expect(address).toBeFocused()
  await expect(dialog.locator('.workspaceRepositoryPrimary')).toBeVisible()
  await expect(dialog.locator('.workspaceRepositoryLoadMode')).toBeVisible()
  await expect(dialog.locator('.workspaceRepositoryOptions')).toBeVisible()
  await expect(dialog.locator('.workspaceLinksActions')).toBeVisible()
  const addressBounds = await address.boundingBox()
  const dialogBounds = await dialog.boundingBox()
  expect(addressBounds!.x).toBeGreaterThanOrEqual(dialogBounds!.x)
  expect(addressBounds!.x + addressBounds!.width).toBeLessThanOrEqual(dialogBounds!.x + dialogBounds!.width)
  await expect(dialog.locator('.workspaceRepositoryExamples button')).toHaveCount(5)
  await page.screenshot({ path: '../../.benchmarks/web-repository-picker.png' })
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  await page.setViewportSize({ width: 390, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await webMenuAction(page, 'File', 'Open from GitHub / GitLab…')
  await expect(dialog).toBeVisible()
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.width).toBeLessThanOrEqual(390)
  await dialog.getByRole('button', { name: 'Touying slides' }).scrollIntoViewIfNeeded()
  await expect(dialog.getByRole('button', { name: 'Open workspace', exact: true })).toBeInViewport()
  await page.screenshot({ path: '../../.benchmarks/web-repository-picker-dark.png' })
})

for (const example of REPOSITORY_EXAMPLES) test(`public example ${example.name} opens its real main and compiles`, async ({ page }) => {
  test.skip(process.env.TYLINA_REAL_GITHUB_SMOKE !== '1', 'Explicit network acceptance suite')
  test.setTimeout(240_000)
  await page.goto('./')
  await webMenuAction(page, 'File', 'Open from GitHub / GitLab…')
  await page.locator('.workspaceRepositoryExamples button').filter({ hasText: example.repository }).click()
  await expect(page.getByRole('dialog', { name: 'Open a workspace', exact: true })).toBeHidden({ timeout: 120_000 })
  await expect.poll(() => new URL(page.url()).searchParams.get('main')).toBe(example.main)
  await expect.poll(async () => (await savedMain(page))?.length ?? 0).toBeGreaterThan(20)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 120_000 })
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('#web-notice')).toBeHidden()
  await page.screenshot({ path: `../../.benchmarks/web-example-${example.name}.png` })
})

test('repository rate-limit recovery connects GitHub in place and retries with session credentials', async ({ page }) => {
  const token = 'test-only-github-token'
  const requests: (string | undefined)[] = []
  await page.route('https://api.github.com/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/user') {
      expect(route.request().headers().authorization).toBe(`Bearer ${token}`)
      await route.fulfill({ json: { login: 'writer', id: 42, name: 'Writer' } })
    } else {
      requests.push(route.request().headers().authorization)
      await route.fulfill({ status: 403, json: { message: 'API rate limit exceeded' } })
    }
  })
  await page.goto('./')
  await webMenuAction(page, 'File', 'Open from GitHub / GitLab…')
  const dialog = page.getByRole('dialog', { name: 'Open a workspace', exact: true })
  await dialog.getByLabel('Repository or workspace URL').fill('https://github.com/testing/private')
  await dialog.getByRole('button', { name: 'Open workspace', exact: true }).click()
  await expect(dialog.getByRole('alert').first()).toContainText('rate limit')
  await dialog.getByLabel('Personal access token', { exact: true }).fill(token)
  await dialog.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  await expect(dialog).toContainText('writer')
  await expect(dialog.getByLabel('Repository or workspace URL')).toHaveValue('https://github.com/testing/private')
  await dialog.getByRole('button', { name: 'Retry opening', exact: true }).click()
  await expect.poll(() => requests.at(-1)).toBe(`Bearer ${token}`)
  expect(requests[0]).toBeUndefined()
  expect(page.url()).not.toContain(token)
  await expect(dialog.getByLabel('Personal access token', { exact: true })).toHaveCount(0)
  await page.reload()
  await webMenuAction(page, 'File', 'Open from GitHub / GitLab…')
  await expect(dialog).toContainText('writer')
})
