import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { observeDocumentNavigation } from './fixtures/navigation-observer'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

async function showSidebar(page: Page, view: 'files' | 'workspaces') {
  if (!await page.getByTestId('workspace-sidebar').isVisible()) {
    await page.locator('#web-toolbar').getByRole('button', { name: 'Sidebar', exact: true }).click()
  }
  if (await page.locator('.workspaceSidebarBody').getAttribute('data-sidebar-view') !== view) {
    await page.locator('#workspace-library-toggle').click()
  }
}

async function openFiles(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'recovery.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({
    'main.typ': strToU8('= First document\n\nOriginal content.'),
    'second.typ': strToU8('= Second document\n\nIndependent main file.')
  })) })
  await expect.poll(() => savedMain(page)).toContain('First document')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
}

async function stopCompilerOnNextEdit(page: Page) {
  if (await page.getByRole('button', { name: 'Split', exact: true }).getAttribute('aria-pressed') !== 'true') {
    await page.getByRole('button', { name: 'Split', exact: true }).click()
  }
  await page.evaluate(() => { (window as any).stopNextCompile = true })
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nEdit preserved during recovery.')
  await expect.poll(() => page.evaluate(() => (window as any).silentlyStopped)).toBe(1)
  await expect.poll(() => savedMain(page)).toContain('Edit preserved during recovery.')
}

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(10_000)
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    Object.assign(window, { stopNextCompile: false, stopNextExactHit: false, silentlyStopped: 0, recoveryEvents: [] })
    const Base = Worker
    window.Worker = class extends Base {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        const events = (window as any).recoveryEvents
        const name = options?.name ?? String(url)
        events.push({ event: 'start', name, at: performance.now() })
        this.addEventListener('message', ({ data }) => events.push({ event: 'response', name, at: performance.now(), data }))
        const send = this.postMessage.bind(this)
        this.postMessage = (message: any) => {
          events.push({ event: 'request', name, at: performance.now(), id: message.id, query: message.query })
          if (((window as any).stopNextCompile && message.query?.kind === 'compileToIncrementalSvgFrame') ||
            ((window as any).stopNextExactHit && message.query?.kind === 'documentTargetForHit' && message.query.mode === 'exact')) {
            (window as any).stopNextCompile = false
            ;(window as any).stopNextExactHit = false
            ;(window as any).silentlyStopped++
            // Real Worker termination intentionally emits no error or response.
            this.terminate()
          } else send(message)
        }
      }
    }
  })
})

test('switching workspace bypasses a silent compiler and preserves old edits', async ({ page }) => {
  await page.goto('./')
  await openFiles(page)
  await stopCompilerOnNextEdit(page)
  await webMenuAction(page, 'File', 'New')
  await expect.poll(() => savedMain(page)).toBe('')
  const bridge = page.getByTestId('document-input-bridge')
  if (await page.getByRole('button', { name: 'Split', exact: true }).getAttribute('aria-pressed') === 'true') {
    await page.getByRole('button', { name: 'Split', exact: true }).click()
  }
  await bridge.focus(); await page.keyboard.insertText('New workspace responds immediately.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 8_000 })
  await expect.poll(() => savedMain(page)).toBe('New workspace responds immediately.')
  // Return through the workspace library and compile the saved previous revision.
  await showSidebar(page, 'workspaces')
  await page.locator('.workspaceRecentButton').filter({ hasText: 'recovery' }).click()
  await expect.poll(() => savedMain(page)).toContain('Edit preserved during recovery.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

test('switching main bypasses a silent compiler in the same workspace', async ({ page }) => {
  await page.goto('./')
  await openFiles(page)
  await stopCompilerOnNextEdit(page)
  await showSidebar(page, 'files')
  const file = page.locator('[data-workspace-file-path]').filter({ hasText: 'second.typ' })
  await file.click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: 'Main file', exact: true }).click()
  await expect.poll(() => savedMain(page)).toContain('Second document')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 8_000 })
  expect(Object.values((await savedWorkspace(page))!.files).some((file) => file.contents.includes('Edit preserved during recovery.'))).toBe(true)
})

test('a silent compiler automatically recovers without reload or source loss', async ({ page }) => {
  test.setTimeout(75_000)
  await page.goto('./')
  await openFiles(page)
  await stopCompilerOnNextEdit(page)
  await expect(page.locator('#web-notice')).toContainText('document engine stopped responding', { timeout: 40_000 })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 15_000 })
  await expect.poll(() => savedMain(page)).toContain('Edit preserved during recovery.')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nStill editable.')
  await expect.poll(() => savedMain(page)).toContain('Still editable.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})

test('workspace menus remain above document loading and scrollbars use the shared custom style', async ({ page }) => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  try {
    await page.goto('./')
    await expect.poll(() => savedMain(page)).not.toBeNull()
    await page.route('**/NotoSerifCJK-Regular.ttc', async (route) => { await gate; await route.continue() })
    const chooser = page.waitForEvent('filechooser')
    await webMenuAction(page, 'File', 'Open…')
    await (await chooser).setFiles({ name: 'loading.typ', mimeType: 'text/plain',
      buffer: Buffer.from('#set text(font: "Noto Serif CJK SC")\n加载时菜单仍然可用。') })
    await expect(page.getByTestId('preview-loading')).toBeVisible()
    await showSidebar(page, 'workspaces')
    const recent = page.locator('.workspaceRecentItem').first()
    const rect = (await recent.boundingBox())!
    await page.mouse.click(rect.x + rect.width - 5, rect.y + 20, { button: 'right' })
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    expect(await menu.evaluate((element) => {
      const box = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(box.right - 15, box.top + 20))
    })).toBe(true)
    await page.screenshot({ path: '../../.benchmarks/workspace-menu-loading.png' })
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Rename Workspace', exact: true })).toBeVisible()
    expect(await page.locator('.documentSurface').evaluate((element) => ({
      standard: getComputedStyle(element).scrollbarWidth,
      custom: getComputedStyle(element, '::-webkit-scrollbar').width,
      radius: getComputedStyle(element, '::-webkit-scrollbar-thumb').borderRadius
    }))).toEqual({ standard: 'auto', custom: '6px', radius: '999px' })
  } finally { release() }
})


for (const stopped of [false, true]) test(`double-click query with timeout=${stopped} releases pointer work and Document input`, async ({ page }) => {
  test.setTimeout(75_000)
  await observeDocumentNavigation(page, 0)
  await page.goto('./')
  await openFiles(page)
  const text = page.locator('.typst-text').last()
  const box = (await text.boundingBox())!
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.5
  await page.evaluate((stopped) => { (window as any).stopNextExactHit = stopped }, stopped)
  await page.mouse.dblclick(x, y)
  if (stopped) await expect.poll(() => page.evaluate(() => (window as any).silentlyStopped)).toBe(1)
  for (let i = 0; i < 20; i++) await page.mouse.click(x + i % 4, y)
  if (stopped) await expect(page.locator('#web-notice')).toContainText('document engine stopped responding', { timeout: 40_000 })
  // The same visible page must accept native input; Source mode and workspace reset are not involved.
  const recoveredBox = (await text.boundingBox())!
  await page.mouse.click(recoveredBox.x + recoveredBox.width * 0.5, recoveredBox.y + recoveredBox.height * 0.5)
  await page.keyboard.insertText('RecoveryMarker')
  await expect.poll(() => savedMain(page), { timeout: 10_000 }).toContain('RecoveryMarker')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Backspace')
  await expect.poll(() => savedMain(page)).toContain('RecoveryMarke')
  await expect.poll(() => savedMain(page)).not.toContain('RecoveryMarker')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.screenshot({ path: '../../.benchmarks/document-hit-recovery.png' })
})


test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return
  const path = info.outputPath('recovery-events.json')
  await writeFile(path, JSON.stringify(await page.evaluate(() => ({
    events: (window as any).recoveryEvents, navigation: (window as any).navigationObservation,
    input: document.querySelector('[data-testid="document-input-bridge"]')?.outerHTML,
    root: Array.from(document.querySelector('[data-testid="tylina-root"]')?.attributes ?? []).map(({ name, value }) => [name, value])
  }))))
  await info.attach('recovery-events', { path, contentType: 'application/json' })
})

test('slow engine work can be cancelled without losing source or restarting the page', async ({ page }, testInfo) => {
  await page.goto('./')
  await openFiles(page)
  await stopCompilerOnNextEdit(page)
  await page.keyboard.insertText(' More queued edits.')
  await expect.poll(() => savedMain(page)).toContain('More queued edits.')
  const notice = page.getByTestId('engine-operation').filter({ hasText: 'Typesetting' })
  await expect(notice).toBeVisible({ timeout: 2_000 })
  await page.screenshot({ path: testInfo.outputPath('slow-engine.png') })
  const before = await savedMain(page)
  const started = Date.now()
  await notice.getByRole('button', { name: 'Cancel engine task (keep edits)' }).click()
  await expect(notice).toHaveCount(0, { timeout: 1_000 })
  expect(await savedMain(page)).toBe(before)
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'idle')
  await expect(page.getByTestId('compile-notice')).toHaveCount(0)
  await expect(page.locator('#web-notice')).not.toBeVisible()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nInput after cancellation.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 10_000 })
  await expect.poll(() => savedMain(page)).toContain('Input after cancellation.')
  await testInfo.attach('cancellation-recovery', { body: JSON.stringify({ elapsedMs: Date.now() - started }), contentType: 'application/json' })
})

test('cancelling a blocked double click releases pending navigation in the same document', async ({ page }) => {
  await page.goto('./')
  await openFiles(page)
  await page.evaluate(() => { (window as any).stopNextExactHit = true })
  const paper = page.locator('.typst-page').first()
  const box = await paper.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.dblclick(box!.x + 140, box!.y + 130)
  await expect.poll(() => page.evaluate(() => (window as any).silentlyStopped)).toBe(1)
  for (let i = 0; i < 12; i++) await page.mouse.click(box!.x + 145 + i, box!.y + 130)
  const notice = page.getByTestId('engine-operation').filter({ hasText: 'Locating cursor' })
  await expect(notice).toBeVisible({ timeout: 2_000 })
  await notice.getByRole('button', { name: 'Cancel engine task (keep edits)' }).click()
  await expect(notice).toHaveCount(0, { timeout: 1_000 })
  await page.mouse.click(box!.x + 150, box!.y + 130)
  const bridge = page.getByTestId('document-input-bridge')
  await expect(bridge).toBeFocused()
  await page.keyboard.insertText('CancelRecovery')
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Backspace')
  await expect.poll(() => savedMain(page)).toContain('CancelRecover')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
})
