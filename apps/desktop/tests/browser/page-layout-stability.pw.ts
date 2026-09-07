import { expect, test, type Page } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

const pageBody = (title: string) => `= ${title}\n#rect(width: 120pt, height: 45pt, fill: rgb("126a87"))\nVisible content.\n`
const initial = '#set page(width: 300pt, height: 180pt, margin: 20pt)\n' +
  pageBody('First page') + '\n#pagebreak()\n' + pageBody('Second page')

async function expectPainted(page: Page) {
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await expect.poll(async () => {
    const png = await page.locator('.documentSurface').screenshot()
    return page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
        let painted = 0
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (Math.abs(pixels[offset] - 18) < 3 && Math.abs(pixels[offset + 1] - 106) < 3 &&
            Math.abs(pixels[offset + 2] - 135) < 3) painted++
        }
        return painted
      } finally { bitmap.close() }
    }, png.toString('base64'))
  }).toBeGreaterThan(100)
}

test('Split, Slides, divider dragging and pagebreak undo keep actual document pixels painted', async ({ page }) => {
  test.setTimeout(100_000)
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'layout.typ', mimeType: 'text/plain', buffer: Buffer.from(initial) })
  await expect.poll(() => savedMain(page)).toBe(initial)
  await expectPainted(page)
  const split = page.getByRole('button', { name: 'Split', exact: true })
  const slides = page.locator('#web-toolbar').getByRole('button', { name: 'Slides', exact: true })
  for (let cycle = 0; cycle < 3; cycle++) {
    await split.click()
    await expectPainted(page)
    const separator = await page.getByRole('separator', { name: 'Resize Source and Document panes' }).boundingBox()
    await page.mouse.move(separator!.x + separator!.width / 2, separator!.y + 60)
    await page.mouse.down()
    await page.mouse.move(separator!.x + (cycle % 2 ? -140 : 140), separator!.y + 60, { steps: 12 })
    await page.mouse.up()
    await expectPainted(page)
    await slides.click()
    await expectPainted(page)
    const source = page.getByTestId('monaco-source-editor')
    await source.click({ position: { x: 100, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    const addition = '\n#pagebreak()\n' + pageBody(`Added page ${cycle}`)
    await page.evaluate((text) => navigator.clipboard.writeText(text), addition)
    await page.keyboard.press('ControlOrMeta+v')
    await expect.poll(() => savedMain(page)).toBe(initial + addition)
    await expect(page.getByTestId('slides-sidebar').getByRole('option')).toHaveCount(3)
    await page.getByTestId('slides-sidebar').getByRole('option').last().click()
    await expect(page.locator('.documentSurface')).toHaveAttribute('data-slides-page-index', '2')
    await expectPainted(page)
    await source.click({ position: { x: 100, y: 12 } })
    await expect(source.getByRole('textbox', { name: 'Editor content', exact: true })).toBeFocused()
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => savedMain(page)).toBe(initial)
    await expect(page.getByTestId('slides-sidebar').getByRole('option')).toHaveCount(2)
    await expectPainted(page)
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect.poll(() => savedMain(page)).toBe(initial + addition)
    await expectPainted(page)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => savedMain(page)).toBe(initial)
    await slides.click()
    await expectPainted(page)
    await split.click()
    await expectPainted(page)
  }
  await page.screenshot({ path: '../../.benchmarks/web-page-layout-stability.png' })
  expect(errors).toEqual([])
})
