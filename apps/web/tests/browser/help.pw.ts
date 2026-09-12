import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { HELP_DOCUMENTS } from '@tylina/editor-host/help-documents'
import { translate } from '@tylina/editor-host/locale'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

for (const locale of ['en', 'zh-CN'] as const) test(`Help opens all ${locale} documents through real WASM, saves editable copies and reuses them offline`, async ({ page, context }) => {
  test.setTimeout(180_000)
  const requests: string[] = [], errors: string[] = []
  page.on('request', (request) => { if (request.url().includes('/assets/tylina-help-')) requests.push(request.url()) })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((locale) => localStorage.setItem('tylina.locale', locale), locale)
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
  expect(requests).toEqual([])
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('A document to preserve. 中文。')
  await expect.poll(() => savedMain(page)).toBe('A document to preserve. 中文。')
  await expect.poll(() => new URL(page.url()).searchParams.get('workspace')).toBeTruthy()
  const originalUrl = page.url()
  let helpRoot: string | undefined
  for (const document of HELP_DOCUMENTS) {
    const expected = await readFile(new URL(`../../../../resources/help/${locale}/${document.fileName}`, import.meta.url), 'utf8')
    await webMenuAction(page, translate(locale, 'menu.help'), translate(locale, document.menuLabelKey))
    await expect.poll(() => savedMain(page)).toBe(expected)
    const workspace = (await savedWorkspace(page))!
    helpRoot ??= workspace.rootPath
    expect(workspace.rootPath).toBe(helpRoot)
    expect(Object.keys(workspace.files)).toHaveLength(HELP_DOCUMENTS.length)
    // Export re-compiles the actual current snapshot, proving each guide is valid Typst.
    const pending = page.waitForEvent('download')
    await webMenuAction(page, locale === 'en' ? 'File' : '文件', locale === 'en' ? 'Export as PDF' : '导出为 PDF')
    const pdf = await pending
    expect((await readFile((await pdf.path())!)).subarray(0, 5).toString()).toBe('%PDF-')
    await expect(page.locator('.typst-doc').first()).toBeVisible()
  }
  expect(requests).toHaveLength(1)
  await webMenuAction(page, translate(locale, 'menu.help'), translate(locale, 'help.quickStart'))
  const original = await readFile(new URL(`../../../../resources/help/${locale}/01-quick-start.typ`, import.meta.url), 'utf8')
  await expect.poll(() => savedMain(page)).toBe(original)
  await page.getByRole('button', { name: locale === 'en' ? 'Split' : '双栏', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nMy local Help notes. 中文。')
  const edited = `${original}\n\nMy local Help notes. 中文。`
  await expect.poll(() => savedMain(page)).toBe(edited)
  await context.setOffline(true)
  await webMenuAction(page, translate(locale, 'menu.help'), translate(locale, 'help.typstReference'))
  const reference = await readFile(new URL(`../../../../resources/help/${locale}/02-typst-reference.typ`, import.meta.url), 'utf8')
  await expect.poll(() => savedMain(page)).toBe(reference)
  await webMenuAction(page, translate(locale, 'menu.help'), translate(locale, 'help.quickStart'))
  await expect.poll(() => savedMain(page)).toBe(edited)
  await expect.poll(() => page.locator('.documentSurface').evaluate((node) => node.scrollTop)).toBe(0)
  expect(requests).toHaveLength(1)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await webMenuAction(page, translate(locale, 'menu.help'), translate(locale, 'help.quickStart'))
  await expect(page.locator('.typst-doc').first()).toBeVisible()
  await expect(page.locator('.typst-doc').first()).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: `../../.benchmarks/web-help-${locale}-narrow.png` })
  await context.setOffline(false)
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe(edited)
  await page.goto(originalUrl)
  await expect.poll(() => savedMain(page)).toBe('A document to preserve. 中文。')
  expect(errors).toEqual([])
})

test('an older Help download cannot replace a newer draft or block input, and corrupt Help leaves the document intact', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const input = page.getByTestId('document-input-bridge')
  await input.waitFor(); await input.focus(); await page.keyboard.insertText('Keep my document.')
  let release!: () => void, received!: () => void
  const gate = new Promise<void>((done) => { release = done }), requested = new Promise<void>((done) => { received = done })
  await page.route('**/assets/tylina-help-en-*.json', async (route) => { received(); await gate; await route.continue() })
  await webMenuAction(page, 'Help', 'Quick Start')
  await requested
  await input.focus(); await page.keyboard.insertText(' Input remains responsive.')
  await expect.poll(() => savedMain(page)).toBe('Keep my document. Input remains responsive.')
  await webMenuAction(page, 'File', 'New')
  await expect.poll(() => savedMain(page)).toBe('')
  const next = (await savedWorkspace(page))!.rootPath
  const response = page.waitForResponse((response) => response.url().includes('/assets/tylina-help-en-'))
  release(); await (await response).finished()
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => { const request = indexedDB.open('tylina-workspaces'); request.onsuccess = () => resolve(request.result) })
    try { return await new Promise<boolean>((resolve) => { const request = db.transaction('workspaces').objectStore('workspaces').getAllKeys()
      request.onsuccess = () => resolve(request.result.some((key) => String(key).includes('/drafts/help-en-'))) }) } finally { db.close() }
  })).toBe(true)
  expect((await savedWorkspace(page))!.rootPath).toBe(next)
  await page.unroute('**/assets/tylina-help-en-*.json')
  await page.route('**/assets/tylina-help-zh-CN-*.json', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }))
  const address = new URL(page.url()); address.searchParams.set('help', 'quick-start'); address.searchParams.set('help-locale', 'zh-CN')
  await page.goto(address.href)
  await expect(page.locator('#web-notice')).toContainText('Integrity check failed')
  expect((await savedWorkspace(page))!.rootPath).toBe(next)
  expect(await savedMain(page)).toBe('')
})

test('an embedding opens Help in a separate application window without saving Help into its host project', async ({ page }) => {
  await page.goto('/?help=quick-start&help-locale=en')
  await expect.poll(() => savedMain(page)).toContain('= Quick Start')
  expect(new URL(page.url()).searchParams.has('help')).toBe(false)
  const sdk = process.env.TYLINA_WEB_PRODUCTION === '1' ? '/tylina-embed.js'
    : `/@fs/${fileURLToPath(new URL('../../../../packages/embed/src/index.ts', import.meta.url))}`
  await page.evaluate(async (sdk) => {
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
    const container = document.createElement('div')
    container.id = 'help-embedding'
    Object.assign(container.style, { position: 'fixed', inset: '0', zIndex: '99999', background: 'white' })
    document.body.append(container)
    const editor = await createTylinaEditor(container, { editorUrl: '/embed.html', locale: 'en',
      workspace: { name: 'Host project', mainFile: 'main.typ', files: { 'main.typ': 'Keep the host project.' } },
      async onSave(workspace: { files: Record<string, string> }) { sessionStorage.setItem('embedding-files', JSON.stringify(workspace.files)) } })
    Object.assign(window, { helpEmbedding: editor })
  }, sdk)
  const frame = page.frameLocator('#help-embedding iframe')
  await expect(frame.locator('.typst-doc')).toBeVisible()
  await frame.getByRole('button', { name: 'Help', exact: true }).click()
  const popup = page.waitForEvent('popup')
  await frame.getByRole('menuitem', { name: 'Quick Start', exact: true }).click()
  const help = await popup
  await expect.poll(() => savedMain(help)).toContain('= Quick Start')
  await expect(help.locator('.typst-doc').first()).toBeVisible()
  expect(await help.evaluate(() => window.opener)).toBe(null)
  expect(await page.evaluate(async () => {
    const editor = (window as any).helpEmbedding
    const workspace = await editor.getWorkspace(); await editor.save(); editor.dispose()
    return workspace.files
  })).toEqual({ 'main.typ': 'Keep the host project.' })
  // Saving an unchanged host project is a no-op; opening Help must not publish a replacement.
  expect(await page.evaluate(() => sessionStorage.getItem('embedding-files'))).toBe(null)
  await help.close()
})
