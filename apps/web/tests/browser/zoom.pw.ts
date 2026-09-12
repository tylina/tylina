import { expect, test } from '@playwright/test'

test('document pinch consumes the native wheel before the browser can zoom the application', async ({ page }) => {
  const messages: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') messages.push(message.text()) })
  await page.goto('/')
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.waitFor()
  await bridge.focus()
  await page.keyboard.insertText('A page for zooming.')
  const preview = page.getByTestId('document-preview')
  await expect(page.locator('.typst-doc')).toBeVisible()
  await expect(preview).toHaveAttribute('data-preview-zoom', '1')
  await page.evaluate(() => {
    const events: { prevented: boolean; trusted: boolean; ctrl: boolean }[] = []
    Object.assign(window, { zoomTestEvents: events })
    window.addEventListener('wheel', (event) => {
      events.push({ prevented: event.defaultPrevented, trusted: event.isTrusted, ctrl: event.ctrlKey })
    }, { passive: true })
  })
  const metrics = () => page.evaluate(() => ({
    scale: visualViewport?.scale, ratio: devicePixelRatio, width: innerWidth,
    toolbar: document.querySelector('#web-toolbar')!.getBoundingClientRect().height
  }))
  const before = await metrics()
  await preview.hover({ position: { x: 250, y: 180 } })
  await page.keyboard.down('Control')
  try { await page.mouse.wheel(0, -20) } finally { await page.keyboard.up('Control') }
  await expect(preview).toHaveAttribute('data-preview-zoom', '1.1')
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'zoomTestEvents').at(-1))).toEqual({
    prevented: true, trusted: true, ctrl: true
  })
  expect(await metrics()).toEqual(before)
  // Chromium's mouse-source pinch follows its touchpad wheel/default-zoom path.
  const cdp = await page.context().newCDPSession(page)
  const box = (await preview.boundingBox())!
  await cdp.send('Input.synthesizePinchGesture', {
    x: box.x + 250, y: box.y + 180, scaleFactor: 1.5, gestureSourceType: 'mouse'
  })
  await expect.poll(() => preview.getAttribute('data-preview-zoom')).not.toBe('1.1')
  expect(await metrics()).toEqual(before)
  const afterPinch = await preview.getAttribute('data-preview-zoom')
  await cdp.detach()
  // A normal scroll still belongs to the viewport; it must not change document zoom.
  await page.mouse.wheel(0, 100)
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'zoomTestEvents').at(-1)?.ctrl)).toBe(false)
  expect(await page.evaluate(() => Reflect.get(window, 'zoomTestEvents').at(-1).prevented)).toBe(false)
  await expect(preview).toHaveAttribute('data-preview-zoom', afterPinch!)
  const reset = page.locator('#web-toolbar [data-action="reset-preview-zoom"]')
  await expect(reset).toBeVisible()
  await bridge.focus()
  await reset.click()
  await expect(preview).toHaveAttribute('data-preview-zoom', '1')
  await expect(reset).toHaveCount(0)
  await expect(bridge).toBeFocused()
  expect(messages).toEqual([])
})
