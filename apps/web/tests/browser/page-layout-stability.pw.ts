import { expect, test, type Page } from '@playwright/test'
import {
  captureRenderedDocumentPages,
  countRenderedDocumentPages
} from './fixtures/rendered-page-evidence'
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

async function countColorPixels({
  page,
  png,
  rgb,
  startYRatio = 0
}: {
  page: Page
  png: Buffer
  rgb: readonly [number, number, number]
  startYRatio?: number
}): Promise<number> {
  return page.evaluate(async ({ base64, rgb, startYRatio }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      const startY = Math.floor(bitmap.height * startYRatio)
      const pixels = context.getImageData(
        0,
        startY,
        bitmap.width,
        bitmap.height - startY
      ).data
      let painted = 0
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if (
          Math.abs(pixels[offset] - rgb[0]) < 3 &&
          Math.abs(pixels[offset + 1] - rgb[1]) < 3 &&
          Math.abs(pixels[offset + 2] - rgb[2]) < 3
        ) painted++
      }
      return painted
    } finally {
      bitmap.close()
    }
  }, { base64: png.toString('base64'), rgb, startYRatio })
}

test('per-page evidence captures each complete rendered SVG page', async ({
  page
}, testInfo) => {
  const source = [
    '#set page(width: 300pt, height: 720pt, margin: 20pt)',
    '= First tall page',
    '#v(500pt)',
    '#align(center, rect(',
    '  width: 160pt,',
    '  height: 48pt,',
    '  fill: rgb("126a87"),',
    '))',
    '#pagebreak()',
    '= Second tall page',
    '#v(500pt)',
    '#align(center, rect(',
    '  width: 160pt,',
    '  height: 48pt,',
    '  fill: rgb("c35433"),',
    '))'
  ].join('\n')
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('./')
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({
    name: 'tall-page.typ',
    mimeType: 'text/plain',
    buffer: Buffer.from(source)
  })
  await expect.poll(() => savedMain(page)).toBe(source)
  await expect(page.getByTestId('tylina-root'))
    .toHaveAttribute('data-compile-status', 'success')
  const onboarding = page.getByRole('button', { name: 'Got it', exact: true })
  if (await onboarding.isVisible()) await onboarding.click()

  const pageCount = await countRenderedDocumentPages(page)
  expect(pageCount).toBe(2)
  const captures = await captureRenderedDocumentPages({
    page,
    pageCount,
    pathForPage: (pageIndex) => testInfo.outputPath(
      `rendered-page-${pageIndex + 1}.png`
    )
  })
  expect(captures).toHaveLength(2)
  expect(await countColorPixels({
    page,
    png: captures[0]!.png,
    rgb: [18, 106, 135],
    startYRatio: 0.75
  })).toBeGreaterThan(100)
  expect(await countColorPixels({
    page,
    png: captures[0]!.png,
    rgb: [195, 84, 51],
    startYRatio: 0.75
  })).toBe(0)
  expect(await countColorPixels({
    page,
    png: captures[1]!.png,
    rgb: [195, 84, 51],
    startYRatio: 0.75
  })).toBeGreaterThan(100)
  expect(await countColorPixels({
    page,
    png: captures[1]!.png,
    rgb: [18, 106, 135],
    startYRatio: 0.75
  })).toBe(0)
  await expect(page.locator('#web-toolbar')).toBeVisible()
})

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
