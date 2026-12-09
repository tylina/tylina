import { expect, type FrameLocator, type Page } from '@playwright/test'

/** The same SDK write receipt and source history must work in local builds and the published cross-origin app. */
export async function verifyEmbeddedLineEndings(page: Page, editor: FrameLocator, binding: string, before: string) {
  const mixed = '\ufeff= Production Agent edit\r\n\nMixed endings.\r中文.\n'
  const canonical = '\ufeff= Production Agent edit\r\n\r\nMixed endings.\r\n中文.\r\n'
  const receipt = await page.evaluate(async ({ contents, binding }) => {
    const embedding = (window as unknown as Record<string, import('../../../../../packages/embed/src/index').TylinaEditor>)[binding]
    await embedding.callTool('read', { file_path: 'main.typ' })
    return embedding.callTool('write', { file_path: 'main.typ', content: contents })
  }, { contents: mixed, binding })
  expect(receipt.isError).not.toBe(true)
  // The same fixture targets older deployed SDKs and new builds with compile-check receipts.
  expect(receipt.structuredContent).toMatchObject({ path: 'main.typ', applied: true, saved: true })
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toBe(canonical)
  await expect(editor.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await editor.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toBe(before)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toBe(canonical)
}
