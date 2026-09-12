import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import { savedMain, downloadMain, webMenuAction } from './helpers'
import { exerciseDocumentNavigation } from './fixtures/document-navigation'
import { verifyEmbeddedLineEndings } from './fixtures/embedded-line-endings'
import { verifyImportedSource } from './fixtures/source-admission'
import { verifySelectionHandoff } from './fixtures/selection-handoff'

const appUrl = process.env.TYLINA_DEPLOYMENT_URL ?? 'https://tylina.github.io/app/'
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
})

test('the deployed app preserves selection Lens input order and local and canonical history', async ({ page }) => {
  await page.goto(appUrl)
  await verifySelectionHandoff(page)
})

test('the deployed app imports mixed line endings without changing bytes and retains editing after reload', async ({ page }) => {
  await page.goto(appUrl)
  await verifyImportedSource(page)
})

test('the deployed workspace sidebar groups the current draft and keeps its source and membership after reload', async ({ page }) => {
  await page.goto(appUrl)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await expect.poll(() => savedMain(page)).not.toBeNull()
  const original = await savedMain(page), sidebar = page.getByTestId('workspace-sidebar')
  if (!await sidebar.isVisible()) await page.locator('#web-toolbar').getByRole('button', { name: 'Sidebar', exact: true }).click()
  await sidebar.locator('[data-workspace-action="new-draft"]').click()
  await page.getByRole('menuitem', { name: 'New Group', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'New Group', exact: true })
  await expect(create.getByRole('textbox')).toBeFocused()
  await create.getByRole('textbox').fill('Writing')
  await page.keyboard.press('Enter')
  await expect(create).not.toBeVisible()
  await expect(sidebar.locator('[data-workspace-action="new-draft"]')).toBeFocused()
  await sidebar.locator('[data-workspace-action="recent-actions"]').click()
  await expect(page.getByRole('menuitem', { name: 'Rename', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Move to Group', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Move to Group', exact: true }).getByRole('button', { name: 'Move to Writing', exact: true }).click()
  const group = sidebar.getByRole('region', { name: 'Writing', exact: true })
  await expect(group.locator('.workspaceRecentItem')).toHaveCount(1)
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await expect(group.locator('.workspaceRecentItem')).toHaveCount(1)
  expect(await savedMain(page)).toBe(original)
  await sidebar.screenshot({ path: '../../.benchmarks/deployed-workspace-groups.png' })
  await group.getByRole('button', { name: 'Group actions: Writing', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Remove Group', exact: true }).click()
  const remove = page.getByRole('dialog', { name: 'Remove Group', exact: true })
  await expect(remove.getByRole('checkbox')).not.toBeChecked()
  await remove.getByRole('checkbox').check()
  await remove.getByRole('button', { name: 'Delete Group and Contents', exact: true }).click()
  await expect(remove).toBeHidden()
  await expect(group).toHaveCount(0)
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe('')
  await expect(sidebar.locator('.workspaceRecentItem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Insert', exact: true }).click()
  const parent = page.getByRole('menu', { name: 'Insert', exact: true })
  await parent.getByRole('menuitem', { name: 'Heading', exact: true }).hover()
  const child = page.getByRole('menu', { name: 'Heading', exact: true })
  await expect(child).toBeVisible()
  await expect(parent).toBeVisible()
  await page.screenshot({ path: '../../.benchmarks/deployed-menu-cascade.png' })
})

test('the download page offers npm installation and both bundle updates on desktop and mobile', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('tylina-language', 'en'))
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(new URL('../download/#harness', appUrl).href)
  const section = page.locator('#harness')
  await expect(section.getByRole('heading', { name: 'Write beside your agent' })).toBeVisible()
  await expect(section.getByRole('link', { name: 'Plugin guide' })).toHaveAttribute('href', 'https://github.com/tylina/dsh-tylina')
  await expect(section.getByRole('link', { name: 'npm', exact: true })).toHaveAttribute('href', 'https://www.npmjs.com/package/dsh-tylina')
  const install = 'dsh plugin --profile web add dsh-tylina'
  await expect(section.locator('[data-command]')).toHaveText(install)
  await section.getByRole('button', { name: 'Copy installation command' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(install)
  await section.getByText('Updates & native compilation', { exact: true }).click()
  for (const command of [
    'dsh plugin --profile web update dsh-tylina@latest',
    'dsh plugin --profile web add dsh-tylina-native',
    'dsh plugin --profile web remove dsh-tylina',
    'dsh plugin --profile web update dsh-tylina-native@latest'
  ]) await expect(section.locator('code').filter({ hasText: command })).toBeVisible()
  await expect(section).toContainText('macOS, Windows, and Linux on x64 / ARM64')
  await section.screenshot({ path: '../../.benchmarks/deployed-harness-downloads.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Choose language', exact: true }).click()
  await page.locator('[data-language-option="zh"]').click()
  await expect(section.getByRole('heading', { name: '与 Agent 并肩写作' })).toBeVisible()
  await section.getByRole('button', { name: '复制安装命令' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(install)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await section.screenshot({ path: '../../.benchmarks/deployed-harness-downloads-narrow.png' })
})

test('the deployed introduction opens the pinned Web app and keeps continuous editing, navigation, saved ZIP and direct reload usable', async ({ page }) => {
  const errors: string[] = [], skillRequests: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => { if (new URL(request.url()).pathname.includes('/agent-skills/')) skillRequests.push(request.url()) })
  const build = await (await page.request.get(new URL('build.json', appUrl).href)).json()
  expect(build.schemaVersion).toBe(1)
  if (process.env.TYLINA_WEB_EXPECTED_REVISION) expect(build.revision).toBe(process.env.TYLINA_WEB_EXPECTED_REVISION)
  await page.goto(new URL('../', appUrl).href)
  await page.screenshot({ path: '../../.benchmarks/deployed-home-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  const hero = page.locator('.hero')
  await expect(hero.getByRole('link', { name: 'Open Web editor', exact: true })).toBeVisible()
  await expect(hero.getByRole('link', { name: 'Download desktop app', exact: true })).toBeVisible()
  await expect(hero.getByRole('link', { name: 'Download desktop app', exact: true })).toHaveAttribute('href', '/download/')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: '../../.benchmarks/deployed-home-mobile.png' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await hero.getByRole('link', { name: 'Open Web editor', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe(new URL(appUrl).pathname)
  await exerciseDocumentNavigation(page)
  await expect(page.locator('#web-toolbar').getByRole('button', { name: 'Agent', exact: true })).toBeVisible()
  await expect(page.locator('.web-brand')).toHaveAttribute('href', 'https://tylina.github.io/')
  await expect.poll(() => page.locator('.web-document-title').evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return Math.abs(bounds.x + bounds.width / 2 - innerWidth / 2)
  })).toBeLessThan(1)
  const beforeReload = await savedMain(page)
  expect(await downloadMain(page)).toBe(beforeReload)
  const directLink = page.url()
  expect(new URL(directLink).pathname).toBe(new URL(appUrl).pathname)
  expect(new URL(directLink).searchParams.size).toBeGreaterThan(0)
  await page.goto(directLink)
  await expect.poll(() => savedMain(page)).toBe(beforeReload)
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 90_000 })
  await page.screenshot({ path: '../../.benchmarks/deployed-web-editor.png' })
  expect(skillRequests).toEqual([])
  expect(errors).toEqual([])
})

test('a published GitHub workspace link downloads the actual pinned repository and compiles its main file', async ({ page }) => {
  const url = new URL(appUrl)
  url.searchParams.set('repo', 'https://github.com/johanvx/typst-undergradmath')
  url.searchParams.set('ref', 'fbd23265e521072d6e40196c2849e2c841cbf68c')
  url.searchParams.set('main', 'undergradmath.typ')
  await page.goto(url.href)
  await expect.poll(async () => (await savedMain(page))?.length ?? 0, { timeout: 90_000 }).toBeGreaterThan(1000)
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 90_000 })
  await expect(page.locator('#web-notice')).toBeHidden()
  expect(new URL(page.url()).searchParams.get('main')).toBe('undergradmath.typ')
  await page.screenshot({ path: '../../.benchmarks/deployed-web-github.png' })
})

test('the deployed presenter entry loads physical pages and speaker notes under /app/', async ({ page }) => {
  await page.goto(appUrl)
  await page.getByTestId('document-input-bridge').waitFor()
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  const source = '#set page(width: 240mm, height: 135mm, margin: 20mm)\n#set text(size: 28pt)\n' +
    '#metadata((pages: ((idx: 0, note: "Opening notes."), (idx: 1, note: "Closing notes.")))) <pdfpc-file>\n' +
    '= First slide\nA deployed presentation.\n#pagebreak()\n= Second slide\nThe next idea.'
  await (await chooser).setFiles({ name: 'Slides.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 90_000 })
  const popup = page.waitForEvent('popup')
  await webMenuAction(page, 'Display', 'Presenter Mode')
  const audience = await popup
  await expect(page.getByTestId('presenter-speaker')).toBeVisible()
  await expect(audience.getByAltText('Slide 1')).toBeVisible()
  expect(new URL(audience.url()).pathname).toBe(new URL('presenter.html', appUrl).pathname)
  await expect(page.locator('.presenterNotes')).toContainText('Opening notes.')
  await page.bringToFront(); await page.keyboard.press('End')
  await expect(audience.getByAltText('Slide 2')).toBeVisible()
  await expect(page.locator('.presenterNotes')).toContainText('Closing notes.')
  await audience.screenshot({ path: '../../.benchmarks/deployed-web-presenter.png' })
  await page.bringToFront(); await page.keyboard.press('Escape')
  await expect.poll(() => audience.isClosed()).toBe(true)
  expect(await savedMain(page)).toBe(source)
})

test('the deployed Help and content import stay editable and visible in a narrow Split layout', async ({ page }) => {
  await page.goto(appUrl)
  await page.getByTestId('document-input-bridge').waitFor()
  await webMenuAction(page, 'Help', 'Quick Start')
  await expect.poll(() => savedMain(page)).toContain('= Quick Start')
  await expect(page.locator('.typst-doc').first()).toBeInViewport({ timeout: 90_000 })
  expect(new URL(page.url()).pathname).toBe(new URL(appUrl).pathname)
  const original = (await savedMain(page))!
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  const source = page.getByTestId('monaco-source-editor')
  await expect.poll(async () => (await page.locator('.documentSurface').boundingBox())!.height).toBeGreaterThan(100)
  await expect(page.locator('.typst-doc').first()).toBeInViewport()
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await webMenuAction(page, 'File', 'Import Content…')
  const dialog = page.getByRole('dialog', { name: 'Import Content', exact: true })
  const raw = dialog.getByRole('textbox', { name: 'Content to import' })
  await expect(raw).toBeFocused()
  await raw.fill('<p>My published Help notes. 中文。</p>')
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('html')
  await expect(dialog.locator('.editorToolPreviewPages img').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeEnabled()
  await dialog.getByRole('tab', { name: 'Source', exact: true }).click()
  const converted = (await dialog.locator('.contentImportConvertedSource').textContent())!
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect.poll(() => savedMain(page)).toBe(original + converted)
  await webMenuAction(page, 'Help', 'Typst Reference')
  await expect.poll(() => savedMain(page)).toContain('= Typst Reference')
  await webMenuAction(page, 'Help', 'Quick Start')
  await expect.poll(() => savedMain(page)).toBe(original + converted)
  await expect(page.locator('.typst-doc').first()).toBeInViewport()
  await page.screenshot({ path: '../../.benchmarks/deployed-help-narrow.png' })
  await page.reload()
  await expect.poll(() => savedMain(page)).toBe(original + converted)
  await expect(page.locator('.typst-doc').first()).toBeInViewport({ timeout: 90_000 })
})

test('a plain external host page can use the deployed SDK, save canonical source and dispose the editor', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Use a real, separate HTTP origin. SDK, iframe, workers, compiler and fonts
  // are requested from the exact /app/ deployment, without intercepted requests.
  const host = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end('<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>')
  })
  await new Promise<void>((resolve, reject) => { host.once('error', reject); host.listen(0, '127.0.0.1', resolve) })
  try {
    const address = host.address()
    if (!address || typeof address === 'string') throw new Error('The embedding test host did not open its HTTP port')
    await page.goto(`http://127.0.0.1:${address.port}/`)
    await page.evaluate(async (baseUrl) => {
      const { createTylinaEditor } = await import(/* @vite-ignore */ new URL('tylina-embed.js', baseUrl).href)
      const editor = await createTylinaEditor(document.getElementById('editor'), { editorUrl: new URL('embed.html', baseUrl).href,
        theme: 'light', locale: 'en', tools: true, workspace: { name: 'Published embedding', mainFile: 'main.typ', files: { 'main.typ': 'A host-owned document.' } },
        async onSave(workspace: { files: Record<string, string> }) { sessionStorage.setItem('host-source', workspace.files['main.typ']) },
        onOpenAgent() { sessionStorage.setItem('host-agent-opened', 'yes') } })
      Object.assign(window, { editor }); await editor.setMode('split')
    }, appUrl)
    const editor = page.frameLocator('#editor iframe')
    await expect(editor.locator('.typst-doc')).toBeVisible({ timeout: 120_000 })
    await editor.getByRole('button', { name: 'Agent', exact: true }).click()
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-agent-opened'))).toBe('yes')
    await expect(editor.locator('.workspaceAgentDock')).toHaveCount(0)
    await editor.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('\n\nSaved to the embedding host. 中文。')
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toContain('Saved to the embedding host. 中文。')
    await verifyEmbeddedLineEndings(page, editor, 'editor', 'A host-owned document.\n\nSaved to the embedding host. 中文。')
    await page.evaluate(async () => {
      const editor = (window as unknown as { editor: { save(): Promise<boolean>; dispose(): void } }).editor
      if (!await editor.save()) throw new Error('The embedding host did not receive the saved source')
      editor.dispose()
    })
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    host.closeAllConnections()
    await new Promise<void>((resolve, reject) => host.close((error) => error ? reject(error) : resolve()))
  }
})
