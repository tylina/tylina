import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-zoom-window-'))
const main = join(temporary, 'main.typ')
await writeFile(main, 'First page.\n#pagebreak()\nSecond page.')
let app
try {
  app = await electron.launch({ executablePath: electronPath,
    args: [join(root, 'apps/desktop/out/main/index.js'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  const preview = page.getByTestId('document-preview')
  const beforeScale = await page.evaluate(() => [visualViewport?.scale, devicePixelRatio])
  const cdp = await page.context().newCDPSession(page)
  const pinch = async (keyboard = false) => {
    const bounds = await preview.boundingBox()
    await cdp.send('Input.synthesizePinchGesture', {
      x: bounds.x + 240, y: bounds.y + 180, scaleFactor: 1.5, gestureSourceType: 'mouse'
    })
    await expect.poll(() => preview.getAttribute('data-preview-zoom')).not.toBe('1')
    expect(await page.evaluate(() => [visualViewport?.scale, devicePixelRatio])).toEqual(beforeScale)
    const reset = page.locator('[data-action="reset-preview-zoom"]')
    const input = page.getByTestId('document-input-bridge')
    if (keyboard) {
      await reset.focus()
      await page.keyboard.press('Enter')
    } else {
      await input.focus()
      const chrome = await page.locator('.documentChromeSurface').boundingBox()
      await page.mouse.move(chrome.x + chrome.width - 30, chrome.y + 20)
      await reset.click()
    }
    await expect(preview).toHaveAttribute('data-preview-zoom', '1')
    await expect(keyboard ? page.locator('.slidesModeButton') : input).toBeFocused()
  }
  await pinch(true)
  await page.locator('.slidesModeButton').focus()
  await page.locator('.slidesModeButton').click()
  await expect(preview).toHaveAttribute('data-slides-mode', 'true')
  await expect(preview).toHaveAttribute('data-slides-page-index', '0')
  await pinch()
  await expect(preview).toHaveAttribute('data-slides-page-index', '0')
  await preview.hover({ position: { x: 240, y: 180 } })
  await page.mouse.wheel(0, 60)
  await expect(preview).toHaveAttribute('data-slides-page-index', '1')
  expect(errors).toEqual([])
  await cdp.detach()
  console.log('PASS: native Document and Slides pinch, reset, stable application scale, and slide scrolling')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
