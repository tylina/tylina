import { expect, type Page } from '@playwright/test'
import { savedMain, savedWorkspace, webMenuAction } from '../helpers'

export const panel = (page: Page) => page.locator('.workspaceSidebarToolPanel').filter({ has: page.locator('.gitPanel') })
export const group = (page: Page, area: 'staged' | 'unstaged') => panel(page).getByRole('region', { name: area === 'staged' ? 'Staged changes' : 'Changes', exact: true })
export async function openGit(page: Page) { await webMenuAction(page, 'File', 'Git'); await expect(panel(page)).toBeVisible() }
export async function append(page: Page, text: string) {
  if (!await page.getByTestId('monaco-source-editor').isVisible()) await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText(text)
  await expect.poll(() => savedMain(page)).toContain(text)
}
export async function commit(page: Page, message: string) {
  await panel(page).getByLabel('Commit message', { exact: true }).fill(message)
  await panel(page).getByRole('button', { name: 'Commit staged changes', exact: true }).click()
  if (await panel(page).getByLabel('Name', { exact: true }).isVisible()) {
    await panel(page).getByLabel('Name', { exact: true }).fill('Tylina writer')
    await panel(page).getByLabel('Email', { exact: true }).fill('writer@example.com')
    await panel(page).getByRole('button', { name: 'Commit staged changes', exact: true }).click()
  }
  await expect(panel(page).getByLabel('Commit message', { exact: true })).toHaveValue('')
  await expect(panel(page).getByText(message.split('\n')[0], { exact: true })).toBeVisible()
}
export async function gitState(page: Page) {
  const root = (await savedWorkspace(page))!.rootPath
  return page.evaluate(async (rootPath) => {
    const db = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open('tylina-workspaces'); open.onsuccess = () => resolve(open.result) })
    try {
      const state = await new Promise<any>((resolve) => { const get = db.transaction('git').objectStore('git').get(rootPath); get.onsuccess = () => resolve(get.result) })
      const objects = await new Promise<any[]>((resolve) => {
        const get = db.transaction('gitObjects').objectStore('gitObjects').getAll(IDBKeyRange.bound([rootPath], [rootPath, []])); get.onsuccess = () => resolve(get.result)
      })
      return { state, objects: objects.map(({ oid, type, bytes }) => ({ oid, type, bytes: Array.from(bytes as Uint8Array) })) }
    } finally { db.close() }
  }, root)
}
