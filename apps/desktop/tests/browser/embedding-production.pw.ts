import { expect, test } from '@playwright/test'
import { verifyEmbeddedLineEndings } from './fixtures/embedded-line-endings'

test('a plain host page loads the distributed SDK and production editor assets', async ({ page }) => {
  test.skip(process.env.TYLINA_WEB_PRODUCTION !== '1', 'Checks the static distribution')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/embedding-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/embedding-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    const embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', theme: 'light', locale: 'en', tools: true,
      workspace: { name: 'Production embedding', mainFile: 'main.typ', files: { 'main.typ': 'Production source.' } },
      async onSave(workspace: { files: Record<string, string> }) {
        sessionStorage.setItem('host-source', workspace.files['main.typ'])
      }
    })
    Object.assign(window, { embedding })
    await embedding.setMode('split')
  })
  const editor = page.frameLocator('#editor iframe')
  await expect(editor.locator('.typst-doc')).toBeVisible()
  await editor.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n\nSaved by the host. 中文。')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('host-source'))).toContain('Saved by the host. 中文。')
  await expect(editor.locator('#web-toolbar [role="status"]')).toHaveCount(0)
  await verifyEmbeddedLineEndings(page, editor, 'embedding', 'Production source.\n\nSaved by the host. 中文。')
  await page.evaluate(async () => {
    const embedding = (window as unknown as { embedding: { save(): Promise<boolean>; dispose(): void } }).embedding
    if (!await embedding.save()) throw new Error('Host save failed')
    embedding.dispose()
  })
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(errors).toEqual([])
})
