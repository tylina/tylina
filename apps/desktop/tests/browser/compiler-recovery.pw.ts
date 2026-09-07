import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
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
    Object.assign(window, { stopNextCompile: false, silentlyStopped: 0 })
    const Base = Worker
    window.Worker = class extends Base {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        const send = this.postMessage.bind(this)
        this.postMessage = (message: any) => {
          if ((window as any).stopNextCompile && message.query?.kind === 'compileToIncrementalSvgFrame') {
            (window as any).stopNextCompile = false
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
