import { test, expect } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { observeDocumentNavigation } from './fixtures/navigation-observer'
import { savedMain } from './helpers'

test('undergradmath responds after rapid clicks and double-clicks', async ({ page }, info) => {
  test.setTimeout(180_000)
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
  })
  const observation = await observeDocumentNavigation(page, 0, [], 2500)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.goto('./?repo=https%3A%2F%2Fgithub.com%2Fjohanvx%2Ftypst-undergradmath&provider=github&ref=main&load=dependencies&main=undergradmath.typ&file=undergradmath.typ&view=document')
    // Wait for the requested repository, not the initial blank draft's successful compile.
    await expect.poll(() => savedMain(page), { timeout: 90_000 }).toContain('Typst Math for Undergrads')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 })
    console.log('loaded', await page.locator('.typstPage').count())
    await page.screenshot({ path: info.outputPath('initial.png') })

    const rawAngle = page.locator('.tsel').filter({ hasText: /^angle$/u }).first()
    await rawAngle.scrollIntoViewIfNeeded()
    const rawAngleBox = await rawAngle.boundingBox()
    expect(rawAngleBox).not.toBeNull()
    await page.mouse.click(
      rawAngleBox!.x + rawAngleBox!.width / 2,
      rawAngleBox!.y + rawAngleBox!.height / 2
    )
    await expect(page.getByRole('status', { name: 'Selected Raw Text' })).toBeVisible()
    await expect(page.locator('[data-preamble-open-suggestion]')).toHaveCount(0)
    await page.keyboard.press('Enter')
    const rawLens = page.getByTestId('source-lens-monaco-editor')
    await expect(rawLens).toBeVisible()
    await expect(rawLens).toContainText('`angle`')
    await page.keyboard.press('Escape')
    await expect(rawLens).toHaveCount(0)

    for (let i = 0; i < 36; i++) {
      await page.locator('.typstPage').first().evaluate((element) => element.scrollIntoView({ block: 'start' }))
      const box = (await page.locator('.typstPage').first().boundingBox())!
      const x = box.x + box.width * (0.25 + (i % 3) * 0.18)
      const y = box.y + Math.min(box.height * (0.16 + (i % 5) * 0.09), 750)
      await page.mouse.click(x, y, { clickCount: i % 2 ? 1 : 2 })
      if (i % 4 === 0) {
        await page.mouse.move(x, y); await page.mouse.down()
        await page.mouse.move(x + 100, y + 18, { steps: 5 }); await page.mouse.up()
      }
    }
    console.log('burst complete')
    await page.keyboard.press('Escape')
    await page.locator('.typstPage').first().evaluate((element) => element.scrollIntoView({ block: 'start' }))
    const point = await page.locator('.typst-text').evaluateAll((elements) => {
      const b = elements.map((element) => element.getBoundingClientRect()).find((b) => b.width > 40 && b.y > 180 && b.y < 600)
      if (!b) throw new Error('No visible text')
      return { x: b.x + 10, y: b.y + b.height / 2 }
    })
    await page.mouse.click(point.x, point.y)
    const beforeInput = await savedMain(page)
    const start = Date.now()
    await page.keyboard.insertText('ResponsivenessMarker')
    const lens = page.getByTestId('source-lens-monaco-editor')
    await expect.poll(async () => (await savedMain(page))?.includes('ResponsivenessMarker') ||
      (await lens.allTextContents()).some((text) => text.includes('ResponsivenessMarker')),
    { timeout: 10_000 }).toBe(true)
    // A rapid click may select a code structure. An invalid replacement belongs
    // in a visible, editable Lens, while the original canonical source is retained.
    if (await lens.isVisible()) {
      await expect(lens).toContainText('ResponsivenessMarker')
      expect(await savedMain(page)).toBe(beforeInput)
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('Backspace')
      await expect(lens).toContainText('ResponsivenessMarke')
      await expect(lens).not.toContainText('ResponsivenessMarker')
      await page.keyboard.press('Escape')
      await expect(lens).toHaveCount(0)
      expect(await savedMain(page)).toBe(beforeInput)
      expect(errors).toEqual([])
      return
    }
    console.log('input persisted', Date.now() - start)
    const edited = (await savedMain(page))!
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Backspace')
    await expect.poll(() => savedMain(page)).toBe(edited.replace('ResponsivenessMarker', 'ResponsivenessMarke'))
    expect(errors).toEqual([])
  } finally {
    await writeFile(info.outputPath('navigation.json'), JSON.stringify(await observation(), null, 2))
    await page.screenshot({ path: info.outputPath('after.png') })
  }
})
