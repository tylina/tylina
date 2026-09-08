import { expect, test } from '@playwright/test'

const appUrl = process.env.TYLINA_DEPLOYMENT_URL ?? 'https://tylina.github.io/app/'
const routes = ['/', '/demo/', '/download/', '/docs/acp/']
const destinations = ['/', '/demo/', 'https://github.com/tylina/tylina-skill', '/download/#harness', '/download/']

for (const language of ['en', 'zh']) {
  test(`the ${language} public pages share navigation, editor access and desktop layout`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('tylina-language', value), language)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const baselines = new Map<number, unknown>()
    for (const route of routes) {
      await page.goto(new URL(route, appUrl).href, { waitUntil: 'domcontentloaded' })
      const header = page.locator('.site-header')
      const navigation = header.getByRole('navigation')
      await expect(header.getByRole('link', { name: language === 'en' ? 'Open editor' : '开始使用', exact: true })).toHaveAttribute('href', '/app/')
      expect(await navigation.getByRole('link').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(destinations)
      const current = navigation.locator('[aria-current="page"]')
      if (route === '/' || route === '/demo/' || route === '/download/') await expect(current).toHaveAttribute('href', route)
      else await expect(current).toHaveCount(0)
      for (const width of [1081, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await expect(navigation.getByRole('link').last()).toBeVisible()
        const layout = await header.evaluate((element) => {
          const controls = [...element.querySelectorAll('.brand, nav a, [data-language-toggle], .header-primary')]
          return controls.map((control) => {
            const box = control.getBoundingClientRect(), style = getComputedStyle(control)
            return { x: box.x, y: box.y, width: box.width, height: box.height,
              font: style.font, background: style.backgroundColor, borderRadius: style.borderRadius }
          })
        })
        if (baselines.has(width)) expect(layout).toEqual(baselines.get(width))
        else baselines.set(width, layout)
        expect(await header.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(width)
      }
      if (language === 'en') await header.screenshot({ path: `../../.benchmarks/site-nav-${route === '/' ? 'home' : route.split('/')[1]}.png` })
    }
    expect(errors).toEqual([])
  })

  test(`the ${language} compact navigation preserves every link and keyboard focus`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('tylina-language', value), language)
    for (const route of routes) {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(new URL(route, appUrl).href, { waitUntil: 'domcontentloaded' })
      const header = page.locator('.site-header'), nav = header.getByRole('navigation')
      const toggle = nav.getByRole('button', { name: language === 'en' ? 'Navigation' : '导航', exact: true })
      for (const width of [320, 390, 1080]) {
        await page.setViewportSize({ width, height: 844 })
        await expect(toggle).toBeVisible()
        await expect(nav.getByRole('link').first()).toBeHidden()
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        expect(await nav.getByRole('link').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))).toEqual(destinations)
        await expect(nav.getByRole('link').last()).toBeVisible()
        expect(await header.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(width)
        await page.keyboard.press('Tab')
        await expect(nav.getByRole('link').first()).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(toggle).toBeFocused()
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      }
      await toggle.click()
      const languages = header.locator('[data-language-toggle]')
      await languages.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(header.getByRole('menu')).toBeVisible()
      await toggle.click()
      await expect(header.getByRole('menu')).toBeHidden()
      const menuBounds = await nav.locator('.site-nav-links').boundingBox()
      await page.mouse.click(8, Math.min(820, menuBounds!.y + menuBounds!.height + 16))
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await page.setViewportSize({ width: 1440, height: 900 })
      await nav.getByRole('link').last().focus()
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(toggle).toBeFocused()
      await toggle.click()
      if (route === '/' && language === 'en') await page.screenshot({ path: '../../.benchmarks/site-nav-mobile.png' })
      await nav.locator('a[href="/download/#harness"]').click()
      await expect(page).toHaveURL(new URL('/download/#harness', appUrl).href)
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    }
  })
}
