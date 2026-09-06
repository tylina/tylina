import { expect, test } from '@playwright/test'
import { webMenuAction, savedMain } from './helpers'

for (const theme of ['light', 'dark'] as const) {
  test(`${theme} writing chrome keeps menus, focus, and narrow font tools usable`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript((theme) => {
      localStorage.setItem('tylina.locale', 'en')
      localStorage.setItem('tylina.colorTheme', theme)
    }, theme)
    await page.goto('./')
    const favicon = await page.locator('link[rel="icon"]').getAttribute('href')
    expect(favicon).toBeTruthy()
    const icon = await page.request.get(new URL(favicon!, page.url()).href)
    expect(icon.ok()).toBe(true)
    expect(await icon.text()).toContain('<title>Tylina</title>')
    const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
    expect(touchIcon).toBeTruthy()
    expect((await page.request.get(new URL(touchIcon!, page.url()).href)).ok()).toBe(true)
    await page.getByTestId('document-input-bridge').waitFor()
    const chooser = page.waitForEvent('filechooser')
    await webMenuAction(page, 'File', 'Open…')
    const source = '#set page(margin: (x: 58pt, y: 48pt))\n#set text(size: 12pt)\n'
      + '= A place to think\n\nA notebook for ideas, questions, and the work between them.\n\n'
      + '== Make room for the document\n\nThe page is the starting point. Write freely, shape an idea, '
      + 'and follow it where it leads. The source is always close at hand.\n\n'
      + '== A little structure\n\n- Keep the important things within reach.\n- Let the details find their place.\n'
      + '- Return to the words.\n\n$ integral_0^1 x^2 dif x = 1/3 $'
    await (await chooser).setFiles({ name: 'Notebook.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
    await expect.poll(() => savedMain(page)).toBe(source)
    await expect(page.locator('.typst-doc')).toBeVisible()
    await expect(page.locator('.web-document-title')).toContainText('Notebook')
    await expect.poll(() => page.locator('#web-toolbar').evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(34)
    await expect(page.locator('#web-toolbar [role="status"]')).toHaveCount(0)
    const toolbar = page.locator('#web-toolbar')
    const agent = toolbar.getByRole('button', { name: 'Agent', exact: true })
    const slides = toolbar.getByRole('button', { name: 'Slides', exact: true })
    const download = toolbar.getByRole('button', { name: 'Download', exact: true })
    const settings = toolbar.getByRole('button', { name: 'Settings', exact: true })
    expect((await agent.boundingBox())!.x).toBeLessThan((await slides.boundingBox())!.x)
    expect((await download.boundingBox())!.x).toBeLessThan((await settings.boundingBox())!.x)
    expect((await settings.boundingBox())!.x - (await download.boundingBox())!.x).toBeLessThan(40)
    await agent.click()
    await expect(agent).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.workspaceTerminalLayout')).toHaveAttribute('data-agent-open', 'true')
    await expect(page.locator('.workspaceAgentDockActions')).toBeVisible()
    await page.screenshot({ path: `../../.benchmarks/web-${theme}-agent-toggle.png` })
    await agent.click()
    await expect(agent).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.workspaceTerminalLayout')).toHaveAttribute('data-agent-open', 'false')

    const sidebar = page.locator('.workspaceSidebar')
    await toolbar.getByRole('button', { name: 'Sidebar', exact: true }).click()
    await expect(sidebar).toBeVisible()
    const background = await sidebar.evaluate((element) => getComputedStyle(element).backgroundColor)
    await sidebar.hover({ position: { x: 80, y: (await sidebar.boundingBox())!.height - 15 } })
    await sidebar.getByRole('button', { name: 'Outline', exact: true }).click()
    const outline = sidebar.getByRole('region', { name: 'Outline', exact: true })
    await expect(outline.getByText('A place to think', { exact: true })).toBeVisible()
    expect(await outline.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(background)
    await page.mouse.move(800, 500)
    const closeOutline = outline.getByRole('button', { name: 'Close Outline', exact: true })
    await expect(closeOutline).toHaveCSS('opacity', '1')
    await page.screenshot({ path: `../../.benchmarks/web-${theme}-sidebar.png` })
    await closeOutline.click()
    const surface = await page.locator('.documentChromeSurface').boundingBox()
    await page.mouse.move(surface!.x + 20, surface!.y + 20)
    const corner = page.locator('.workspaceSidebarCornerToggle')
    await expect(corner).toHaveCSS('opacity', '1')
    await page.screenshot({ path: `../../.benchmarks/web-${theme}-sidebar-corner.png` })
    await corner.click()
    await expect(sidebar).toBeHidden()
    await page.screenshot({ path: `../../.benchmarks/web-${theme}.png` })
    const file = page.getByRole('button', { name: 'File', exact: true })
    await file.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name: 'New', exact: true })).toBeFocused()
    await page.keyboard.press('End')
    await expect(page.getByRole('menuitem', { name: 'Export Tool…', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(file).toBeFocused()
    await expect(page.getByRole('menu')).toHaveCount(0)

    for (const width of [1440, 1200, 1024, 720, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await expect.poll(() => page.locator('#web-toolbar').evaluate((toolbar) => {
        const title = toolbar.querySelector('.web-document-title')!.getBoundingClientRect()
        const navigation = toolbar.querySelector('.web-navigation')!.getBoundingClientRect()
        const controls = toolbar.querySelector('.web-view-controls')!.getBoundingClientRect()
        return Math.abs(title.x + title.width / 2 - innerWidth / 2) < 1 &&
          title.x >= navigation.right && title.right <= controls.left && title.width > 0
      })).toBe(true)
      await expect(page.locator('.web-brand')).toBeVisible()
      await expect(page.locator('.web-brand')).toHaveAttribute('href', 'https://tylina.github.io/')
      await expect(page.locator('#web-toolbar').getByRole('button', { name: 'Agent', exact: true })).toBeVisible()
      expect(await page.locator('.documentChromeSurface .appTitlebar').count()).toBe(0)
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => page.locator('#web-toolbar').evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(34)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await page.screenshot({ path: `../../.benchmarks/web-${theme}-narrow.png` })
    await webMenuAction(page, 'Tools', 'Fonts')
    const dialog = page.getByRole('dialog', { name: 'Fonts', exact: true })
    await expect(dialog.locator('.fontBrowserList button').first()).toBeVisible()
    await expect.poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    await expect(dialog.getByPlaceholder('Search fonts')).toBeFocused()
    await expect.poll(() => dialog.locator('.fontBrowserSample img').evaluateAll((images) =>
      images.some((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    await page.screenshot({ path: `../../.benchmarks/web-${theme}-narrow-fonts.png` })
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused()
    expect(await savedMain(page)).toBe(source)
    expect(errors).toEqual([])
  })
}
