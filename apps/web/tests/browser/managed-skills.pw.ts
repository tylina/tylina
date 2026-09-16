import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

import { webMenuAction } from './helpers'

test('installs and restores a standard SKILL.md archive', async ({ page, context }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  await createVersionOneManagedSkillDatabase(page)

  const settings = await openSkillSettings(page)
  const chooser = page.waitForEvent('filechooser')
  await settings.getByRole('button', { name: 'Choose ZIP…', exact: true }).click()
  await (await chooser).setFiles({
    name: 'lab-policy.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(skillArchive())
  })
  const review = settings.getByRole('region', {
    name: 'Review Skill installation',
    exact: true
  })
  await expect(review).toBeVisible()
  await expect(review.getByText('# Lab Policy', { exact: false })).toBeVisible()
  await review.locator('summary').click()
  await expect(review.getByText('references/policy.md', { exact: true })).toBeVisible()
  await settings.getByRole('button', { name: 'Trust and install', exact: true }).click()

  const row = settings.locator('[data-managed-skill="user/lab-policy"]')
  await expect(row).toBeVisible()
  await expect(row.getByText('Enabled', { exact: true })).toBeVisible()

  const persisted = await managedSkillStorage(page)
  expect(persisted.descriptors).toEqual([
    expect.objectContaining({
      key: 'user/lab-policy',
      descriptor: expect.objectContaining({
        id: 'lab-policy',
        enabled: true
      })
    })
  ])
  expect(persisted.archives).toEqual([
    expect.objectContaining({
      key: 'user/lab-policy',
      revision: expect.any(String),
      archiveBytes: expect.any(Uint8Array)
    })
  ])
  expect(persisted.descriptors[0]).not.toHaveProperty('descriptor.archiveFileName')
  expect(JSON.stringify(persisted)).not.toMatch(/configuration|permission|secret/i)

  await settings.locator('.appSettingsClose').click()
  await page.reload()
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', {
    timeout: 60_000
  })
  const restored = await openSkillSettings(page)
  await expect(restored.locator('[data-managed-skill="user/lab-policy"]')
    .getByText('Enabled', { exact: true })).toBeVisible()

  const otherTab = await context.newPage()
  otherTab.on('pageerror', (error) => errors.push(error.message))
  await otherTab.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await otherTab.goto('./')
  await expect(otherTab.getByTestId('tylina-root')).toHaveAttribute(
    'data-compile-status',
    'success',
    { timeout: 60_000 }
  )
  const otherSettings = await openSkillSettings(otherTab)
  const otherRow = otherSettings.locator('[data-managed-skill="user/lab-policy"]')
  await expect(otherRow.getByText('Enabled', { exact: true })).toBeVisible()

  await otherRow.getByRole('switch', { name: 'Enable Skill', exact: true }).click()
  await expect(otherRow.getByText('Disabled', { exact: true })).toBeVisible()
  await regainFocus(page)
  await expect(row.getByText('Disabled', { exact: true })).toBeVisible()

  await row.getByRole('button', { name: 'Revoke trust', exact: true }).click()
  await expect(row.getByText('Review required', { exact: true })).toBeVisible()
  await regainFocus(otherTab)
  await expect(otherRow.getByText('Review required', { exact: true })).toBeVisible()

  await otherRow.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(otherSettings.getByText('# Lab Policy', { exact: false })).toBeVisible()
  await otherSettings.getByRole('button', { name: 'Trust this content', exact: true }).click()
  await expect(otherRow.getByText('Disabled', { exact: true })).toBeVisible()
  await otherRow.getByRole('switch', { name: 'Enable Skill', exact: true }).click()
  await expect(otherRow.getByText('Enabled', { exact: true })).toBeVisible()

  await regainFocus(page)
  await expect(row.getByText('Enabled', { exact: true })).toBeVisible()
  await row.getByRole('button', { name: 'Remove', exact: true }).click()
  await row.locator('.appSettingsManagedSkillRemove')
    .getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(row).toHaveCount(0)
  await regainFocus(otherTab)
  await expect(otherRow).toHaveCount(0)

  await otherTab.close()
  expect(errors).toEqual([])
})

async function openSkillSettings(page: Page) {
  await webMenuAction(page, 'File', 'Settings')
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('button', { name: 'MCP & Skills', exact: true }).click()
  await expect(settings.getByText('Installed Skills', { exact: true })).toBeVisible()
  return settings
}

async function regainFocus(page: Page): Promise<void> {
  await page.bringToFront()
  // Headless Chromium keeps every page's window focused. Dispatch the lifecycle
  // event that a real tab activation delivers so this test exercises the refresh.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

async function managedSkillStorage(page: Page) {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tylina-workspaces-managed-skills')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const transaction = database.transaction(['skillDescriptors', 'skillArchives'])
      const readAll = (store: string) => new Promise<unknown[]>((resolve, reject) => {
        const request = transaction.objectStore(store).getAll()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const [descriptors, archives] = await Promise.all([
        readAll('skillDescriptors'),
        readAll('skillArchives')
      ])
      return { descriptors, archives }
    } finally {
      database.close()
    }
  })
}

async function createVersionOneManagedSkillDatabase(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open('tylina-workspaces-managed-skills', 1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('skillDescriptors', { keyPath: 'key' })
      opening.result.createObjectStore('skillArchives', { keyPath: 'key' })
    }
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      opening.result.close()
      resolve()
    }
  }))
}

function skillArchive(): Uint8Array<ArrayBuffer> {
  return zipSync({
    'SKILL.md': strToU8(
      '---\nname: lab-policy\ndescription: Apply reviewed laboratory writing conventions.\n---\n\n# Lab Policy\n'
    ),
    'references/policy.md': strToU8('Use the reviewed policy.')
  })
}
