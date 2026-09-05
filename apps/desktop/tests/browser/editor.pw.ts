import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
})

test('Source accepts real Tinymist completion and compiles the resulting source', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open…', exact: true }).click()
  await (await picker).setFiles({ name: 'main.typ', mimeType: 'text/plain', buffer: Buffer.from('#let browser_completion = 42\n#bro') })
  await expect.poll(() => savedMain(page)).toContain('#let browser_completion = 42')
  // A failed first compile opens Source for recovery automatically.
  await expect(page.getByRole('button', { name: 'Split', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.press('Control+Space')
  const option = page.getByRole('option').filter({ hasText: 'browser_completion' })
  await expect(option).toBeVisible({ timeout: 30_000 })
  await option.click()
  await page.keyboard.press('Enter')
  await expect.poll(() => savedMain(page)).toContain('#browser_completion')
  await expect(page.locator('.typst-doc')).toBeVisible()
  expect(errors).toEqual([])
})

async function savedMain(page: Page): Promise<string | null> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tylina-workspaces', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const session = await new Promise<any>((resolve) => {
        const request = db.transaction('session').objectStore('session').get('current')
        request.onsuccess = () => resolve(request.result)
      })
      if (!session) return null
      const record = await new Promise<any>((resolve) => {
        const request = db.transaction('workspaces').objectStore('workspaces').get(session.currentWorkspace.workspaceRootPath)
        request.onsuccess = () => resolve(request.result)
      })
      return record?.workspace.files[record.workspace.mainFilePath]?.contents ?? null
    } finally { db.close() }
  })
}

async function downloadMain(page: Page): Promise<string> {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download ZIP', exact: true }).click()
  const archive = await download
  const bytes = await readFile((await archive.path())!)
  const files = unzipSync(bytes)
  const source = Object.entries(files).find(([path]) => path.endsWith('.typ'))
  expect(source).toBeDefined()
  return new TextDecoder().decode(source![1])
}

test('Document input, source undo/redo, saved ZIP, and refresh preserve the same source', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('Hello, browser. 中文。')
  await expect.poll(() => savedMain(page)).toContain('Hello, browser. 中文。')
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  const source = page.getByTestId('monaco-source-editor')
  await source.click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nSource tail.')
  await expect.poll(() => savedMain(page)).toContain('Source tail.')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => savedMain(page)).not.toContain('Source tail.')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(() => savedMain(page)).toContain('Source tail.')
  const sourceBeforeRefresh = await savedMain(page)
  const exported = await downloadMain(page)
  expect(exported).toBe(sourceBeforeRefresh)
  await expect(page.locator('.web-save-status')).toHaveText('Saved in this browser')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Split', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => savedMain(page)).toBe(sourceBeforeRefresh)
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: '../../.benchmarks/web-writing.png' })
  expect(errors).toEqual([])
})

test('Chinese font loading keeps Source editable and compiles its latest revision', async ({ page }) => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let downloads = 0
  await page.route('**/*.otf', async (route) => { downloads++; await gate; await route.continue() })
  try {
    await page.goto('/')
    const picker = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Open…', exact: true }).click()
    await (await picker).setFiles({ name: 'main.typ', mimeType: 'text/plain',
      buffer: Buffer.from('#set text(font: "Noto Serif CJK SC")\n= 中文字体\n\n$ sum_(i=1)^n i $') })
    await page.getByRole('button', { name: 'Split', exact: true }).click()
    await expect.poll(() => downloads).toBeGreaterThan(0)
    await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('\n\n下载期间继续输入。')
    await expect.poll(() => savedMain(page)).toContain('下载期间继续输入。')
    release()
    await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.web-save-status')).toHaveText('Saved in this browser')
    await expect(page.locator('#web-notice')).toBeHidden()
  } finally { release() }
})

test('failed IndexedDB writes keep edits available for ZIP recovery and prevent closing', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
  await page.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText('Saved before quota.')
  await expect.poll(() => savedMain(page)).toBe('Saved before quota.')
  await expect(page.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
  // Inject a write failure at the IndexedDB boundary; reads and committed data remain real.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === 'workspaces') throw new DOMException('The quota has been exceeded', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nRecovery copy after quota.')
  await expect(page.locator('#web-notice')).toContainText('Browser storage is full')
  await expect(page.locator('.web-save-status')).toHaveText('Unsaved changes')
  expect(await savedMain(page)).toBe('Saved before quota.')
  const guarded = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(guarded).toBe(true)
  expect(await downloadMain(page)).toBe('Saved before quota.\n\nRecovery copy after quota.')
})
