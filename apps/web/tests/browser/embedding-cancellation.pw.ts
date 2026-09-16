import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRuntimeSocket } from '../../../../integrations/dsh-tylina/plugin/src/socket'
import { readToolText } from './fixtures/read-tool-result'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/embedding-cancellation.html', import.meta.url))}`
const sdk = `/@fs/${fileURLToPath(new URL('../../../../packages/embed/src/index.ts', import.meta.url))}`
const remoteRuntime = `/@fs/${fileURLToPath(new URL('../../../../packages/browser-host/src/remote-runtime.ts', import.meta.url))}`
const socketSdk = `/@fs/${fileURLToPath(new URL('../../../../packages/embed/src/websocket-runtime.ts', import.meta.url))}`

for (const mode of ['WASM', 'Native'] as const) test(`${mode} embedding cancels host reads and compilation through its real carriers, then continues editing`, async ({ page }, info) => {
  test.skip(mode === 'Native' && (!process.env.TYLINA_NATIVE_SIDECAR || !process.env.TYLINA_NATIVE_LSP), 'Requires release Native executables')
  test.setTimeout(120_000)
  const serverEvents: string[] = []
  const server = mode === 'Native' ? createServer((request, response) => {
    serverEvents.push(`HTTP ${request.method} ${request.url}`)
    response.writeHead(404); response.end()
  }) : undefined
  const runtime = server ? createRuntimeSocket({ authorize: (request) => request.headers.origin === 'http://127.0.0.1:4181' ? undefined : 403,
    sidecar: { command: process.env.TYLINA_NATIVE_SIDECAR!, args: ['--serve'] },
    languageServer: { command: process.env.TYLINA_NATIVE_LSP!, args: ['lsp'] } }) : undefined
  let endpoint: string | undefined
  if (server && runtime) {
    server.on('upgrade', (request, socket, head) => {
      serverEvents.push(`Upgrade ${request.headers.origin}`)
      runtime.upgrade(request, socket, head)
    })
    server.on('connection', () => serverEvents.push('Connection'))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    endpoint = `ws://127.0.0.1:${(server.address() as { port: number }).port}/runtime`
  }
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    // Serve the host over HTTP so Chromium observes its real loopback address space.
    await page.goto(fixture)
    await page.evaluate(async ({ sdk, socketSdk, endpoint }) => {
      const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
      const { createWebSocketRuntime } = await import(/* @vite-ignore */ socketSdk)
      const state = { startedRead: false, abortedRead: false, completedRead: false, errors: [] as string[], language: [] as any[], resets: 0 }
      Object.assign(window, { cancelState: state })
      const editor = await createTylinaEditor(document.getElementById('editor'), {
        editorUrl: '/embed.html', locale: 'en', tools: true,
        createRuntime: endpoint ? () => {
          const runtime = createWebSocketRuntime(endpoint, (error: Error) => state.errors.push(error.message))
          runtime.onNotification((notification: { method: string }) => {
            if (notification.method === 'tylina/languageServiceReset') state.resets++
          })
          Object.assign(window, { nativeRuntime: runtime })
          return { ...runtime, request(request: any, signal?: AbortSignal) {
            if (request.channel === 'language') state.language.push(request)
            return runtime.request(request, signal)
          } }
        } : undefined,
        workspace: { name: 'Cancellation recovery', mainFile: 'main.typ',
          files: { 'main.typ': '= Ready\n\nKeep editing.', 'slow.typ': '#lorem(100000)' },
          filePaths: ['main.typ', 'slow.typ', 'wait.typ'] },
        fileSystem: { async readFile(path: string, signal: AbortSignal) {
          if (path !== 'wait.typ') throw new Error(`Unexpected dependency: ${path}`)
          state.startedRead = true
          return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
            state.abortedRead = true
            setTimeout(() => { state.completedRead = true; reject(signal.reason) }, 30)
          }, { once: true }))
        } },
        async onSave() {}, onError: (error: Error) => state.errors.push(error.message)
      })
      Object.assign(window, { editor, cancelState: state })
    }, { sdk, socketSdk, endpoint })
    const frame = page.frameLocator('#editor iframe')
    await expect.poll(async () => ({
      visible: await frame.locator('.typst-doc').isVisible(),
      errors: await page.evaluate(() => (window as any).cancelState.errors),
    }), { timeout: 30_000 }).toEqual({ visible: true, errors: [] })
    const call = (command: string, args: unknown = {}) => page.evaluate(({ command, args }) =>
      (window as any).editor.callTool('tylina', { command, args }), { command, args })
    expect((await call('document.validate')).structuredContent.valid).toBe(true)
    const start = (file: string) => page.evaluate((file) => {
      const controller = new AbortController()
      Object.assign(window, { cancelController: controller, cancelResult: null })
      void (window as any).editor.callTool('tylina', { command: 'document.setMain', args: { file } }, { signal: controller.signal }).then(
        () => { (window as any).cancelResult = 'unexpected success' },
        (error: Error) => { (window as any).cancelResult = error.name }
      )
    }, file)
    await start('wait.typ')
    await expect.poll(() => page.evaluate(() => (window as any).cancelState.startedRead)).toBe(true)
    await page.evaluate(() => (window as any).cancelController.abort())
    await expect.poll(() => page.evaluate(() => (window as any).cancelResult)).toBe('AbortError')
    expect(await page.evaluate(() => (window as any).cancelState)).toMatchObject({ abortedRead: true, completedRead: true, errors: [] })
    await start('slow.typ')
    // A real long compile, cancelled while running; the safety timeout belongs to the test runner.
    await page.waitForTimeout(100)
    await page.evaluate(() => (window as any).cancelController.abort())
    await expect.poll(() => page.evaluate(() => (window as any).cancelResult), { timeout: 15_000 }).toBe('AbortError')
    expect((await call('document.validate')).structuredContent.valid).toBe(true)
    expect((await page.evaluate(() => (window as any).editor.getWorkspace())).mainFile).toBe('main.typ')
    await page.evaluate(() => (window as any).editor.callTool('read', { file_path: 'main.typ' }))
    await page.evaluate(() => (window as any).editor.callTool('write', { file_path: 'main.typ',
      content: '= Recovered\n\nEditing remains available.'
    }))
    expect((await call('document.validate')).structuredContent.valid).toBe(true)
    await expect(frame.locator('.typst-doc')).toBeVisible()
    await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await expect(frame.getByTestId('external-edit-transition')).toHaveCount(0)
    await page.evaluate(() => (window as any).editor.setMode('split'))
    await expect(frame.getByTestId('monaco-source-editor')).toBeVisible()
    await frame.getByTestId('monaco-source-editor').click({ position: { x: 90, y: 12 } })
    let initializations = 0
    if (mode === 'Native') {
      await expect.poll(() => page.evaluate(() => (window as any).cancelState.language.some((request: any) =>
        request.payload.params?.command === 'tinymist.pinMain'))).toBe(true)
      const mainPath = await page.evaluate(() => (window as any).cancelState.language.find((request: any) =>
        request.payload.params?.command === 'tinymist.pinMain').payload.params.arguments[0])
      initializations = await page.evaluate(() => (window as any).cancelState.language.filter((request: any) => request.payload.method === 'initialize').length)
      const outcome = await page.evaluate(async ({ file, remoteRuntime }) => {
        const { createRemoteBrowserRuntime } = await import(/* @vite-ignore */ remoteRuntime)
        const language = createRemoteBrowserRuntime((window as any).nativeRuntime).languageService
        const request = language.request({ requestId: 'remote-export',
          method: 'workspace/executeCommand', params: { command: 'tinymist.exportPdf', arguments: [file, {}, { write: false, open: false }] }
        })
        const timer = setTimeout(() => { void language.cancelRequest('remote-export') }, 100)
        try { await request; return 'unexpected success' }
        catch (error) { return (error as Error).name }
        finally { clearTimeout(timer) }
      }, { file: posix.join(posix.dirname(mainPath), 'slow.typ'), remoteRuntime })
      expect(outcome).toBe('AbortError')
      await expect.poll(() => page.evaluate(() => (window as any).cancelState.resets)).toBe(1)
    }
    await frame.getByTestId('monaco-source-editor').click({ position: { x: 90, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('\n\nHuman editing after cancellation.')
    await expect.poll(async () => readToolText(await page.evaluate(() => (
      window as any
    ).editor.callTool('read', { file_path: 'main.typ' }))))
      .toContain('Human editing after cancellation.')
    await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (mode === 'Native') {
      await expect.poll(() => page.evaluate(() => (window as any).cancelState.language.filter((request: any) => request.payload.method === 'initialize').length))
        .toBeGreaterThan(initializations)
      await expect.poll(() => page.evaluate(() => (window as any).cancelState.language.filter((request: any) => request.payload.method === 'textDocument/didOpen')
        .some((request: any) => request.payload.params.textDocument.text.includes('Human editing after cancellation.')))).toBe(true)
      await page.keyboard.type('\n#tex', { delay: 30 })
      await page.keyboard.press('Control+Space')
      await expect(frame.locator('.suggest-widget')).toBeVisible()
      await expect(frame.locator('.suggest-widget')).toContainText('text')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Backspace')
      await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    }
    await page.evaluate(() => (window as any).editor.setMode('document'))
    await expect(frame.locator('.typst-doc')).toBeVisible()
    await page.screenshot({ path: info.outputPath(`embedding-${mode.toLowerCase()}-cancel-recovery.png`) })
    expect(await page.evaluate(() => (window as any).cancelState.errors)).toEqual([])
    expect(errors).toEqual([])
  } catch (error) {
    await info.attach('runtime-state', { body: JSON.stringify(await page.evaluate(() => (window as any).cancelState)), contentType: 'application/json' })
    await page.screenshot({ path: info.outputPath('before-disposal.png') })
    throw error
  } finally {
    await info.attach('native-socket-events', { body: JSON.stringify(serverEvents), contentType: 'application/json' })
    await page.evaluate(() => (window as any).editor?.dispose()).catch(() => undefined)
    runtime?.dispose()
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
