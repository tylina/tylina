import { expect, test, type Page } from '@playwright/test'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

async function gallery(page: Page) {
  await webMenuAction(page, 'Templates', 'Browse templates…')
  const dialog = page.getByRole('dialog', { name: 'Templates', exact: true })
  await dialog.getByPlaceholder('Search templates').fill('Monochrome')
  await dialog.locator('.templateGalleryCard').filter({ has: page.locator(
    '[data-template-card-favorite="tylina:slides/plain/monochrome@4.0"]') }).locator('.templateGalleryCardMain').click()
  return dialog
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.route('https://packages.typst.org/preview/index.json', (route) => route.abort())
})

test('inserts the complete Slides template into the current Document with undo, redo and reload', async ({ page }) => {
  await page.goto('/')
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'Current.typ', mimeType: 'text/plain', buffer: Buffer.from('Keep this document.\n') })
  await expect.poll(() => savedMain(page)).toBe('Keep this document.\n')
  await expect(page.locator('.typst-doc')).toBeVisible()
  const before = (await savedWorkspace(page))!
  const dialog = await gallery(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => dialog.evaluate((element) => element.scrollWidth)).toBe(390)
  await page.screenshot({ path: '../../.benchmarks/web-template-insert-narrow.png' })
  await dialog.getByRole('button', { name: 'Insert into document', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => savedMain(page)).toContain('#include "/templates/')
  const inserted = (await savedWorkspace(page))!
  expect(inserted.rootPath).toBe(before.rootPath)
  expect(inserted.mainFilePath).toBe(before.mainFilePath)
  expect(inserted.files[inserted.mainFilePath!].contents).toContain('Keep this document.')
  expect(Object.keys(inserted.files).some((path) => path.endsWith('/template.typ'))).toBe(true)
  expect(Object.keys(inserted.files).some((path) => path.endsWith('/theme.md'))).toBe(true)
  await expect.poll(() => page.locator('.typstPage[data-page-index]').count()).toBeGreaterThan(1)
  await webMenuAction(page, 'Edit', 'Undo')
  await expect.poll(() => savedMain(page)).toBe('Keep this document.\n')
  await expect.poll(async () => Object.keys((await savedWorkspace(page))!.files).length).toBe(Object.keys(before.files).length)
  await webMenuAction(page, 'Edit', 'Redo')
  await expect.poll(() => savedMain(page)).toBe(inserted.files[inserted.mainFilePath!].contents)
  await page.reload()
  await expect.poll(() => page.locator('.typstPage[data-page-index]').count()).toBeGreaterThan(1)
  expect(await savedMain(page)).toBe(inserted.files[inserted.mainFilePath!].contents)
})

test('closing the gallery cancels a delayed insertion without adding files or source', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
  await expect.poll(() => savedWorkspace(page)).not.toBeNull()
  const before = (await savedWorkspace(page))!
  const dialog = await gallery(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let started!: () => void
  const request = new Promise<void>((resolve) => { started = resolve })
  await page.route('**/web-templates/*.zip', async (route) => {
    started(); await gate; await route.continue().catch(() => undefined)
  })
  try {
    await dialog.getByRole('button', { name: 'Insert into document', exact: true }).click()
    await request
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    release()
    await gallery(page)
    await expect(dialog.getByRole('button', { name: 'Insert into document', exact: true })).toBeEnabled()
    expect((await savedWorkspace(page))!.files).toEqual(before.files)
  } finally { release() }
})

test('insertion replaces the captured Source selection and keeps the rest of the file', async ({ page }) => {
  await page.goto('/')
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await picker).setFiles({ name: 'Selected.typ', mimeType: 'text/plain', buffer: Buffer.from('Alpha Beta') })
  await expect.poll(() => savedMain(page)).toBe('Alpha Beta')
  await expect(page.locator('.typst-doc')).toBeVisible()
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  for (let index = 0; index < 5; index++) await page.keyboard.press('Shift+ArrowRight')
  const dialog = await gallery(page)
  await dialog.getByRole('button', { name: 'Insert into document', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => savedMain(page)).toContain('#include "/templates/')
  expect(await savedMain(page)).not.toContain('Alpha')
  expect(await savedMain(page)).toContain(' Beta')
  await webMenuAction(page, 'Edit', 'Undo')
  await expect.poll(() => savedMain(page)).toBe('Alpha Beta')
})
