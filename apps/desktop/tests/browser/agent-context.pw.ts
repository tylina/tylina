import { expect, test } from '@playwright/test'

test('one command entry reads Document and Split selection after chat focus and applies exact source edits', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/agent-context-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><input aria-label="Harness chat" placeholder="Ask about the selected text"><div id="editor" style="height:95vh"></div></body></html>' }))
  await page.goto('/agent-context-host')
  await page.evaluate(async () => {
    const url = '/tylina-embed.js'
    const { createTylinaEditor } = await import(/* @vite-ignore */ url)
    ;(window as any).embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { id: 'agent-context', name: 'Agent context', mainFile: 'main.typ',
        files: { 'main.typ': '', 'notes.txt': 'Selected notes 中文 😀' }, resources: {} },
      async onSave() {}
    })
  })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 })
  const command = (command: string, args = {}) => page.evaluate(({ command, args }) =>
    (window as any).embedding.callTool('tylina', { command, args }), { command, args })
  expect(await page.evaluate(async () => (await (window as any).embedding.listTools()).map((tool: any) => tool.name))).toEqual(['tylina'])
  const help = await command('help')
  expect(help.structuredContent.commands).toContainEqual(expect.objectContaining({ command: 'editor.state' }))
  const bridge = frame.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.insertText('Human and Agent edit together.')
  await expect.poll(async () => (await command('file.read', { file: 'main.typ' })).structuredContent.text).toBe('Human and Agent edit together.')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await command('editor.state')).structuredContent.selection?.text).toBe('.')
  await page.getByRole('textbox', { name: 'Harness chat' }).fill('What did I select?')
  const document = await command('editor.state')
  expect(document.structuredContent).toMatchObject({ mode: 'document', surface: 'document', selection: { file: 'main.typ', kind: 'source', text: '.' } })
  await page.evaluate(() => (window as any).embedding.setMode('split'))
  const source = frame.getByTestId('monaco-source-editor')
  await source.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('textbox', { name: 'Harness chat' }).focus()
  const selected = (await command('editor.state')).structuredContent.selection
  expect(selected).toMatchObject({ kind: 'source', start: 0, text: 'Human and Agent edit together.' })
  const edit = await command('file.edit', { file: selected.file, expectedSha256: selected.sourceSha256,
    edits: [{ start: 10, end: 15, text: 'AI' }] })
  expect(edit.isError, JSON.stringify(edit)).not.toBe(true)
  expect((await command('file.read', { file: 'main.typ' })).structuredContent.text).toBe('Human and AI edit together.')
  expect((await command('document.validate')).structuredContent.valid).toBe(true)
  await expect(frame.getByText(/Typing new content/u)).toHaveCount(0, { timeout: 20_000 })
  await page.screenshot({ path: '../../.benchmarks/web-agent-context.png' })
  await page.evaluate(() => (window as any).embedding.dispose())
  expect(errors).toEqual([])
})
