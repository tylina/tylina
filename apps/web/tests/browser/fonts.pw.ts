import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

test('Fonts previews with Typst, imports durable bytes, and inserts an undoable font setting', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const input = page.getByTestId('document-input-bridge')
  await input.waitFor()
  await input.focus()
  const original = 'A font workflow. 中文。'
  await page.keyboard.insertText(original)
  await expect(page.locator('.typst-doc')).toBeVisible()
  await webMenuAction(page, 'Tools', 'Fonts')
  const dialog = page.getByRole('dialog', { name: 'Fonts', exact: true })
  await dialog.locator('.fontBrowserList button').filter({ hasText: 'Noto Serif CJK SC' }).click()
  await dialog.getByLabel('Preview text').fill('字体预览 0123')
  const preview = dialog.getByRole('img', { name: 'Typst preview in Noto Serif CJK SC' })
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  expect(await savedMain(page)).toBe(original)

  const font = await readFile(new URL('../../../../packages/wasm-runtime/generated/fonts/LibertinusSerif-Regular.otf', import.meta.url))
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Import fonts…', exact: true }).click()
  await (await chooser).setFiles({ name: 'Custom Serif.otf', mimeType: 'font/otf', buffer: font })
  await expect(dialog.getByRole('button', { name: 'Custom Serif.otf', exact: true })).toBeVisible()
  const workspace = (await savedWorkspace(page))!
  const path = Object.keys(workspace.resources).find((path) => path.endsWith('/fonts/Custom Serif.otf'))!
  expect(Buffer.from(workspace.resources[path].contentsBase64!, 'base64')).toEqual(font)
  await dialog.getByRole('button', { name: 'Insert into preamble', exact: true }).click()
  await expect.poll(() => savedMain(page)).toContain('Noto Serif CJK SC')
  await page.screenshot({ path: '../../.benchmarks/web-fonts.png' })
  await dialog.getByRole('button', { name: 'Close Fonts', exact: true }).click()
  await input.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => savedMain(page)).toBe(original)

  const download = page.waitForEvent('download')
  await webMenuAction(page, 'File', 'Download ZIP')
  const archive = await download
  const files = unzipSync(await readFile((await archive.path())!))
  expect(Buffer.from(files['fonts/Custom Serif.otf'])).toEqual(font)
  await page.reload()
  await webMenuAction(page, 'Tools', 'Fonts')
  await expect(dialog.getByRole('button', { name: 'Custom Serif.otf', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Custom Serif.otf', exact: true }).click()
  await expect(dialog).toBeHidden()
  const file = page.locator('[data-workspace-file-path]').filter({ hasText: 'Custom Serif.otf' })
  await expect(file).toBeVisible()
  await file.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(async () => (await savedWorkspace(page))?.resources[path]).toBeUndefined()
  await webMenuAction(page, 'Tools', 'Fonts')
  await expect(dialog.getByRole('button', { name: 'Custom Serif.otf', exact: true })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Tools', exact: true })).toBeFocused()
  expect(errors).toEqual([])
})

test('Font import rejects malformed bytes before changing a working workspace', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await page.getByTestId('document-input-bridge').waitFor()
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('Preserve this document.')
  await expect(page.locator('.typst-doc')).toBeVisible()
  await expect.poll(() => savedMain(page)).toBe('Preserve this document.')
  const before = await savedWorkspace(page)
  await webMenuAction(page, 'Tools', 'Fonts')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import fonts…', exact: true }).click()
  await (await chooser).setFiles({ name: 'broken.otf', mimeType: 'font/otf', buffer: Buffer.from('Not a supported font') })
  await expect(page.locator('.fontWorkspaceFiles [role="status"]')).toContainText('Could not import')
  expect((await savedWorkspace(page))?.resources).toEqual(before?.resources)
  expect(await savedMain(page)).toBe('Preserve this document.')
})

test('the font catalog stays lazy and a failed sample can retry without editing the document', async ({ page }) => {
  const downloads: string[] = []
  let plexAttempts = 0
  page.on('request', (request) => {
    const name = new URL(request.url()).pathname.split('/').at(-1)!
    if (['.otf', '.ttf', '.ttc'].some((suffix) => name.endsWith(suffix))) downloads.push(name)
  })
  await page.route('**/IBMPlexSerif-Regular*.otf', async (route) => {
    if (plexAttempts++ === 0) await route.fulfill({ status: 503, body: 'Temporarily unavailable' })
    else await route.continue()
  })
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await page.getByTestId('document-input-bridge').waitFor()
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('Lazy fonts preserve this document.')
  await expect.poll(() => savedMain(page)).toBe('Lazy fonts preserve this document.')
  await expect(page.locator('.typst-doc')).toBeVisible()
  const original = await savedMain(page)
  expect(downloads.some((file) => file.includes('CJK') || file.includes('Plex'))).toBe(false)
  await webMenuAction(page, 'Tools', 'Fonts')
  const dialog = page.getByRole('dialog', { name: 'Fonts', exact: true })
  for (const name of ['Noto Sans CJK HK', 'Noto Sans Mono CJK TC', 'Noto Serif CJK JP', 'IBM Plex Math', 'IBM Plex Sans Thai Looped',
    'Inter', 'Fira Code', 'STIX Two Text', 'STIX Two Math']) {
    await expect(dialog.locator('.fontBrowserList button').filter({ hasText: name }).first()).toBeAttached()
  }
  expect(downloads.some((file) => file.includes('Plex'))).toBe(false)
  await dialog.getByLabel('Preview text').fill('Typography 0123456789')
  await dialog.getByRole('button', { name: /^IBM Plex Serif \d+$/ }).click()
  await expect(dialog.locator('.fontBrowserSample [role="status"]')).toContainText('HTTP 503')
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(dialog.getByRole('img', { name: 'Typst preview in IBM Plex Serif', exact: true })).toBeVisible()
  expect(plexAttempts).toBe(2)
  expect(await savedMain(page)).toBe(original)
  expect(downloads.some(file => ['Inter-', 'FiraCode-', 'STIXTwo'].some(prefix => file.startsWith(prefix)))).toBe(false)
  for (const [family, file] of [['Inter', 'Inter-Variable'], ['Fira Code', 'FiraCode-Variable'], ['STIX Two Text', 'STIXTwoText-Variable'],
    ['STIX Two Math', 'STIXTwoMath-Regular']]) {
    await dialog.getByRole('button', { name: new RegExp(`^${family} \\d+$`) }).click()
    await expect(dialog.getByRole('img', { name: `Typst preview in ${family}`, exact: true })).toBeVisible()
    expect(downloads.some(name => name.startsWith(file))).toBe(true)
    expect(await savedMain(page)).toBe(original)
  }
  await page.screenshot({ path: '../../.benchmarks/web-expanded-fonts.png' })
})

test('independent font downloads overlap and the slow notice reports actual loading progress', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await expect(page.locator('.typst-doc')).toBeVisible()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const pending = new Set<string>()
  await page.route('**/IBMPlex*.otf', async (route) => {
    pending.add(route.request().url())
    await gate
    await route.continue().catch(() => {})
  })
  const picker = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  const source = '#set text(font: "IBM Plex Serif")\nRegular *Bold* _Italic_ *_Bold italic_*'
  await (await picker).setFiles({ name: 'parallel-fonts.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  try {
    await expect.poll(() => pending.size).toBeGreaterThanOrEqual(2)
    const notice = page.getByTestId('engine-operation').filter({ hasText: 'Loading fonts' }).first()
    await expect(notice).toBeVisible()
    await expect(notice.locator('.engineOperationCount')).toHaveText(/\d+\/\d+/)
    await page.screenshot({ path: info.outputPath('font-progress.png') })
  } finally { release() }
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 20_000 })
  await expect(page.getByTestId('engine-operation')).toHaveCount(0)
  expect(await savedMain(page)).toBe(source)
  await expect(page.locator('.typst-doc')).toBeVisible()
})

test('variable font weight ranges come from real metadata without preloading the font', async ({ page }) => {
  const downloads: string[] = []
  page.on('request', (request) => { if (request.url().includes('FiraCode-Variable')) downloads.push(request.url()) })
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('Variable font metadata.')
  await expect(page.locator('.typst-doc')).toBeVisible()
  await webMenuAction(page, 'Tools', 'Fonts')
  const dialog = page.getByRole('dialog', { name: 'Fonts', exact: true })
  const family = dialog.getByRole('button', { name: /^Fira Code \d+$/ })
  await expect(family).toBeVisible()
  expect(downloads).toHaveLength(0)
  await family.click()
  await expect(dialog.locator('.fontBrowserVariants')).toContainText('Weight 300–700')
  await expect(dialog.getByRole('img', { name: 'Typst preview in Fira Code', exact: true })).toBeVisible()
  expect(downloads).toHaveLength(1)
  expect(await savedMain(page)).toBe('Variable font metadata.')
  await page.screenshot({ path: '../../.benchmarks/web-variable-font-axes.png' })
})
