import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readToolText } from './fixtures/read-tool-result'

const embedSdk = process.env.TYLINA_WEB_PRODUCTION === '1' ? '/tylina-embed.js'
  : `/@fs/${fileURLToPath(new URL('../../../../packages/embed/src/index.ts', import.meta.url))}`

test('mainless Agent edits survive save failure and main deletion stays undoable through the shared editor', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/mainless-agent-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/mainless-agent-host')
  await page.evaluate(async (sdk) => {
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
    ;(window as any).embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { id: 'mainless-agent', name: 'Mainless project', mainFile: null,
        files: { 'notes.txt': 'Original notes' }, resources: {} },
      async onSave(workspace: any) {
        if ((window as any).failSave) throw new Error('Test storage unavailable')
        ;(window as any).lastSavedWorkspace = workspace
      }
    })
  }, embedSdk)
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('workspace-empty-document')).toBeVisible({ timeout: 30_000 })
  const tool = (name: string, input: object = {}) => page.evaluate(({ name, input }) =>
    (window as any).embedding.callTool(name, input), { name, input })
  const command = (command: string, args: object = {}) => tool('tylina', { command, args })
  const save = () => page.evaluate(() => (window as any).embedding.save())
  expect((await command('editor.state')).structuredContent).toMatchObject({ mainFile: null, selection: null })
  await page.evaluate(() => { (window as any).failSave = true })
  const edit = await tool('edit', { file_path: 'notes.txt',
    old_string: 'Original',
    new_string: 'Edited'
  })
  expect(edit.structuredContent.saved).toBe(false)
  expect(readToolText(await tool('read', { file_path: 'notes.txt' }))).toBe('Edited notes')
  await page.evaluate(() => { (window as any).failSave = false })
  expect(await save()).toBe(true)
  expect(await page.evaluate(() => (window as any).lastSavedWorkspace.files['notes.txt'])).toBe('Edited notes')
  expect((await tool('write', { file_path: 'main.typ', content: 'A real document.' })).isError).not.toBe(true)
  expect((await command('document.setMain', { file: 'main.typ' })).isError).not.toBe(true)
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 })
  await tool('read', { file_path: 'main.typ' })
  expect((await tool('remove', { file_path: 'main.typ', allow_compile_errors: true })).isError).not.toBe(true)
  await expect(frame.getByTestId('workspace-empty-document')).toBeVisible()
  await frame.getByTestId('workspace-empty-document').click()
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(async () => (await command('editor.state')).structuredContent.mainFile).toBe('main.typ')
  expect(readToolText(await tool('read', { file_path: 'main.typ' }))).toBe('A real document.')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  await page.keyboard.press('ControlOrMeta+Shift+Z')
  await expect(frame.getByTestId('workspace-empty-document')).toBeVisible()
  expect((await command('editor.state')).structuredContent.mainFile).toBe(null)
  expect(await save()).toBe(true)
  expect(await page.evaluate(() => (window as any).lastSavedWorkspace.files)).toEqual({ 'notes.txt': 'Edited notes' })
  await page.screenshot({ path: '../../.benchmarks/web-mainless-agent.png' })
  await page.evaluate(() => (window as any).embedding.dispose())
  expect(errors).toEqual([])
})

test('one command entry reads Document and Split selection after chat focus and applies exact source edits', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/agent-context-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><input aria-label="Harness chat" placeholder="Ask about the selected text"><div id="editor" style="height:95vh"></div></body></html>' }))
  await page.goto('/agent-context-host')
  await page.evaluate(async (sdk) => {
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
    ;(window as any).embedding = await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', tools: true, locale: 'en', theme: 'light',
      workspace: { id: 'agent-context', name: 'Agent context', mainFile: 'main.typ',
        files: { 'main.typ': '', 'notes.txt': 'Selected notes 中文 😀' }, resources: {} },
      async onSave(workspace: any) {
        if ((window as any).failSave) throw new Error('Test storage unavailable')
        ;(window as any).lastSavedWorkspace = workspace
      }
    })
  }, embedSdk)
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 })
  const tool = (name: string, input: object = {}) => page.evaluate(({ name, input }) =>
    (window as any).embedding.callTool(name, input), { name, input })
  const command = (command: string, args: object = {}) => tool('tylina', { command, args })
  const save = () => page.evaluate(() => (window as any).embedding.save())
  expect(await page.evaluate(async () => (await (window as any).embedding.listTools())
    .map((tool: any) => tool.name))).toEqual(['tylina', 'read', 'edit', 'write', 'remove', 'list'])
  const help = await command('help')
  expect(help.structuredContent.commands).toContainEqual(expect.objectContaining({ command: 'editor.state' }))
  const bridge = frame.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.insertText('Human and Agent edit together.')
  await expect.poll(async () => readToolText(await tool('read', { file_path: 'main.typ' })))
    .toBe('Human and Agent edit together.')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await bridge.focus()
  await expect(bridge).toBeFocused()
  await expect.poll(() => bridge.evaluate((node: HTMLTextAreaElement) => ({ readOnly: node.readOnly, disabled: node.disabled }))).toEqual({ readOnly: false, disabled: false })
  const input = await page.context().newCDPSession(page)
  try {
    await input.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
    await expect(bridge).toHaveAttribute('data-composing', 'true')
    await expect(command('view.set', { target: 'mode', value: 'split' })).rejects.toThrow('composition')
    await expect(command('view.set', { target: 'templates', value: true })).rejects.toThrow('composition')
    await expect(command('presenter', { action: 'start' })).rejects.toThrow('composition')
    expect((await command('view.state')).structuredContent.mode).toBe('document')
    expect(readToolText(await tool('read', { file_path: 'main.typ' }))).toBe('Human and Agent edit together.')
    await input.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
  } finally { await input.detach() }
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await command('editor.state')).structuredContent.selection?.text).toBe('.')
  await page.getByRole('textbox', { name: 'Harness chat' }).fill('What did I select?')
  const document = await command('editor.state')
  expect(document.structuredContent).toMatchObject({ mode: 'document', surface: 'document', selection: { file: 'main.typ', kind: 'source', text: '.' } })
  const changedView = await command('view.set', { target: 'mode', value: 'split' })
  expect(changedView.isError, JSON.stringify(changedView)).not.toBe(true)
  expect(changedView.structuredContent.mode).toBe('split')
  expect((await command('view.state')).structuredContent.mode).toBe('split')
  const source = frame.getByTestId('monaco-source-editor')
  await source.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('textbox', { name: 'Harness chat' }).focus()
  const selected = (await command('editor.state')).structuredContent.selection
  expect(selected).toMatchObject({ kind: 'source', start: 0, text: 'Human and Agent edit together.' })
  const edit = await tool('edit', { file_path: selected.file,
    old_string: 'Agent',
    new_string: 'AI'
  })
  expect(edit.isError, JSON.stringify(edit)).not.toBe(true)
  expect(readToolText(await tool('read', { file_path: 'main.typ' }))).toBe('Human and AI edit together.')
  expect((await command('document.validate')).structuredContent.valid).toBe(true)
  await expect(frame.getByText(/Typing new content/u)).toHaveCount(0, { timeout: 20_000 })
  await source.click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  const sourceInput = await page.context().newCDPSession(page)
  try {
    await sourceInput.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
    await expect(command('view.set', { target: 'mode', value: 'document' })).rejects.toThrow('composition')
    expect((await command('view.state')).structuredContent.mode).toBe('split')
    expect(readToolText(await tool('read', { file_path: 'main.typ' }))).toBe('Human and AI edit together.')
    await sourceInput.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
  } finally { await sourceInput.detach() }
  await expect.poll(async () => readToolText(await tool('read', { file_path: 'main.typ' })))
    .toBe('Human and AI edit together.')
  await source.click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.evaluate(() => { (window as any).failSave = true })
  await page.keyboard.insertText('!')
  expect(await save()).toBe(false)
  expect(readToolText(await tool('read', { file_path: 'main.typ' }))).toBe('Human and AI edit together.!')
  await page.evaluate(() => { (window as any).failSave = false })
  expect(await save()).toBe(true)
  expect(await page.evaluate(() => (window as any).lastSavedWorkspace.files['main.typ'])).toBe('Human and AI edit together.!')
  await source.click()
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(async () => readToolText(await tool('read', { file_path: 'main.typ' })))
    .toBe('Human and AI edit together.')
  await page.screenshot({ path: '../../.benchmarks/web-agent-context.png' })
  await page.evaluate(() => (window as any).embedding.dispose())
  expect(errors).toEqual([])
})
