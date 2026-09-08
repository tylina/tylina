import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { zipSync, unzipSync, strToU8 } from 'fflate'
import { savedMain, webMenuAction } from './helpers'

test('Download offers real PDF, complete workspace ZIP and the existing export tool with keyboard focus', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const source = '= Download a project\n\nThis draft keeps its resources.\n'
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'Project.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({
    'main.typ': strToU8(source), 'assets/example.bin': new Uint8Array([0, 255, 123, 1])
  })) })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  let trigger = page.locator('#web-download-menu')
  let menu = page.getByRole('menu', { name: 'Download', exact: true })
  await trigger.focus(); await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  const download = async (label: string) => {
    await trigger.click()
    const pending = page.waitForEvent('download')
    await menu.getByRole('menuitem', { name: label, exact: true }).click()
    const result = await pending
    return readFile((await result.path())!)
  }
  const pdf = await download('Export as PDF')
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  const archive = unzipSync(await download('Download ZIP'))
  expect(new TextDecoder().decode(archive['main.typ'])).toBe(source)
  expect([...archive['assets/example.bin']]).toEqual([0, 255, 123, 1])
  await trigger.click()
  await menu.getByRole('menuitem', { name: 'Export Tool…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    trigger = page.locator('#web-more-menu')
    menu = page.getByRole('menu', { name: 'More', exact: true })
    await trigger.click()
    await expect(menu).toBeInViewport()
    expect(await menu.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  }
  expect((await download('Export as PDF')).subarray(0, 5).toString()).toBe('%PDF-')
  const mobileArchive = unzipSync(await download('Download ZIP'))
  expect(new TextDecoder().decode(mobileArchive['main.typ'])).toBe(source)
  expect([...mobileArchive['assets/example.bin']]).toEqual([0, 255, 123, 1])
  expect(await savedMain(page)).toBe(source)
})
