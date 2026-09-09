import { expect, type Page, type Locator } from '@playwright/test'

export async function exercisePreambleTyping(page: Page, preamble: Locator): Promise<string> {
  await page.keyboard.insertText('//')
  let prefix = '//'
  for (const character of 'abcdef') {
    await page.keyboard.insertText(character)
    prefix += character
    await expect(preamble.locator('.view-lines')).toContainText(prefix)
  }
  await page.keyboard.type('burst', { delay: 0 })
  await expect(preamble.locator('.view-lines')).toContainText('//abcdefburst')
  for (let index = 0; index < 5; index++) await page.keyboard.press('Backspace')
  await expect(preamble.locator('.view-lines')).toContainText('//abcdef')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.insertText('X')
  await expect(preamble.locator('.view-lines')).toContainText('//abcdeXf')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')
  await expect(preamble.locator('.view-lines')).toContainText('//abcde')
  await page.keyboard.insertText('😀')
  const input = await page.context().newCDPSession(page)
  await input.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
  await input.send('Input.insertText', { text: '测试' })
  await input.detach()
  prefix = '//abcde😀测试'
  await expect(preamble.locator('.view-lines')).toContainText(prefix)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.insertText('后')
  await expect(preamble.locator('.view-lines')).toContainText('//abcde😀测后试')
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(preamble.locator('.view-lines')).toContainText(prefix)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect(preamble.locator('.view-lines')).toContainText('//abcde😀测后试')
  return '//abcde😀测后试'
}
