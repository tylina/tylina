import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

export async function savedWorkspace(page: Page): Promise<PersistedWorkspaceRecord | null> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tylina-workspaces')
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
      return record?.workspace ?? null
    } finally { db.close() }
  })
}

export async function downloadMain(page: Page): Promise<string> {
  const download = page.waitForEvent('download')
  await webMenuAction(page, 'File', 'Download ZIP')
  const archive = await download
  const bytes = await readFile((await archive.path())!)
  const files = unzipSync(bytes)
  const source = Object.entries(files).find(([path]) => path.endsWith('.typ'))
  expect(source).toBeDefined()
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(source![1])
}

export async function webMenuAction(page: Page, menu: string, item: string, harness: 'pi' | 'ai-sdk' | false = 'pi') {
  const top = page.getByRole('button', { name: menu, exact: true })
  const compact = page.getByRole('button', { name: /^(Main menu|主菜单)$/u })
  await expect.poll(async () => await top.isVisible() || await compact.isVisible()).toBe(true)
  if (await top.isVisible()) await top.click()
  else {
    await compact.click()
    await page.getByRole('menuitem', { name: menu, exact: true }).click()
  }
  await page.getByRole('menuitem', { name: item, exact: true }).click()
  if (menu === 'Tools' && item === 'Agent' && harness) await chooseBrowserHarness(page, harness)
}

export async function chooseBrowserHarness(page: Page, harness: 'pi' | 'ai-sdk' = 'pi') {
  const choice = page.locator(`.workspaceAgentPicker [data-harness-id="${harness}"]`)
  const config = page.locator('.workspaceAgentSessionConfigSummary')
  if (!await choice.isVisible() && !await config.isVisible()) {
    await page.locator('.workspaceAgentHeader').getByRole('button', { name: 'New conversation', exact: true }).click()
  }
  await expect.poll(async () => await choice.count() > 0 || await config.count() > 0).toBe(true)
  if (await choice.isVisible()) await choice.click()
}

export async function savedMain(page: Page): Promise<string | null> {
  const workspace = await savedWorkspace(page)
  return workspace?.mainFilePath ? workspace.files[workspace.mainFilePath]?.contents ?? null : null
}
