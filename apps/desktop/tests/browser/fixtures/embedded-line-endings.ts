import { expect, type FrameLocator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'

/** The same SDK write receipt and source history must work in local builds and the published cross-origin app. */
export async function verifyEmbeddedLineEndings(page: Page, editor: FrameLocator, binding: string, before: string) {
  const mixed = '\ufeff= Production Agent edit\r\n\nMixed endings.\r中文.\n'
  const canonical = '\ufeff= Production Agent edit\r\n\r\nMixed endings.\r\n中文.\r\n'
  const receipt = await page.evaluate(async ({ contents, binding }) => {
    const embedding = (window as unknown as Record<string, import('../../../../../packages/embed/src/index').TylinaEditor>)[binding]
    const read = await embedding.callTool('tylina_read_file', { file: 'main.typ' })
    const sha256 = (read.structuredContent as { sha256: string }).sha256
    return embedding.callTool('tylina_write_file', { file: 'main.typ', contents, expectedSha256: sha256 })
  }, { contents: mixed, binding })
  expect(receipt.isError).not.toBe(true)
  expect(receipt.structuredContent).toEqual({ applied: true, saved: true, files: [{ file: 'main.typ',
    sha256: createHash('sha256').update(canonical).digest('hex'), lineEndingsNormalized: true }] })
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toBe(canonical)
  await expect(editor.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await editor.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toBe(before)
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toBe(canonical)
}
