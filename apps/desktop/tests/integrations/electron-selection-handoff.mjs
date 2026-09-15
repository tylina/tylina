import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { connectCdp, waitForCdpValue } from '../../../../benchmarks/electron/cdp-client.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from '../../../../benchmarks/electron/devtools-target.mjs'
import { launchBenchmarkElectron } from '../../../../benchmarks/electron/launch-electron.mjs'
import { seedElectronWorkspaceSession } from '../../../../benchmarks/electron/workspace-session-fixture.mjs'
import { dispatchKey } from '../../../../benchmarks/electron/source-interactions.mjs'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-selection-handoff-'))
try {
  for (const mode of ['document', 'split']) await verify(mode)
} finally { await rm(temporary, { recursive: true, force: true }) }

async function verify(mode) {
  const workspacePath = join(temporary, mode, 'workspace')
  const userDataPath = join(temporary, mode, 'user-data')
  await mkdir(workspacePath, { recursive: true }); await mkdir(userDataPath)
  const file = join(workspacePath, 'main.typ')
  await writeFile(file, '')
  seedElectronWorkspaceSession({ fixture: { name: 'Selection handoff', source: '' },
    mainFilePath: file, mode, userDataPath, workspacePath })
  const remoteDebuggingPort = await reserveLoopbackPort()
  const child = launchBenchmarkElectron({ electronMode: 'preview', repoRootPath,
    sidecarPath: join(repoRootPath, 'target/release', process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'),
    userDataPath, remoteDebuggingPort })
  let client
  try {
    const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
    client = await connectCdp(target.webSocketDebuggerUrl)
    await client.send('Page.enable'); await client.send('Page.bringToFront')
    const compiled = () => waitForCdpValue(client,
      `document.querySelector('[data-testid="tylina-root"]')?.dataset.compileStatus === 'success'`,
      { timeoutMs: 60_000, description: `real ${mode} compilation` })
    const saved = async (expected) => {
      let actual
      for (let attempt = 0; attempt < 300; attempt++) {
        actual = await readFile(file, 'utf8').catch((error) => {
          if (error.code === 'ENOENT') return null
          throw error
        })
        if (actual === expected) return
        await delay(30)
      }
      assert.equal(actual, expected)
    }
    const press = (key, keyCode, modifiers = 0) => dispatchKey(client, {
      key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
      windowsVirtualKeyCode: keyCode, modifiers
    })
    const primary = process.platform === 'darwin' ? 4 : 2
    await compiled()
    if (mode === 'split') {
      const { result } = await client.send('Runtime.evaluate', { returnByValue: true,
        expression: `(() => {
          const bounds = document.querySelector('[data-testid="document-preview"]').getBoundingClientRect()
          return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 3 }
        })()` })
      await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...result.value,
        button: 'left', clickCount: 1 })
      await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...result.value,
        button: 'left', clickCount: 1 })
    }
    await waitForCdpValue(client, `(() => {
      const input = document.querySelector('[data-testid="document-input-bridge"]')
      input?.focus(); return !!input && document.activeElement === input
    })()`, { description: `${mode} Document input focus` })
    const original = 'A document for selection.'
    await client.send('Input.insertText', { text: original })
    await saved(original); await compiled()
    await press('ArrowLeft', 37, 8)
    await press('Enter', 13)
    await client.send('Input.insertText', { text: 'Fast' })
    await press('Backspace', 8)
    await client.send('Input.insertText', { text: 'er' })
    await press('ArrowLeft', 37)
    await client.send('Input.insertText', { text: '!' })
    await press('z', 90, primary)
    await press('z', 90, primary | 8)
    const lensText = (text) => waitForCdpValue(client,
      `document.querySelector('[data-testid="source-lens-monaco-editor"]')?.textContent.replaceAll('\\u00a0', ' ').includes(${JSON.stringify(text)})`,
      { description: `${mode} exact Lens draft ${text}` })
    await lensText('Fase!r')
    const { result: caretResult } = await client.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const editor = document.querySelector('[data-testid="source-lens-monaco-editor"]')
        const native = editor?.querySelector('.native-edit-context')
        return {
          nativeCaretColor: native ? getComputedStyle(native).caretColor : null,
          monacoCaretCount: editor?.querySelectorAll('.cursors-layer > .cursor').length ?? 0
        }
      })()`
    })
    assert.deepEqual(caretResult.value, {
      nativeCaretColor: 'rgba(0, 0, 0, 0)',
      monacoCaretCount: 1
    })
    assert.equal(await readFile(file, 'utf8'), original)
    await press('a', 65, primary)
    await client.send('Input.imeSetComposition', { text: 'ceshi', selectionStart: 5, selectionEnd: 5 })
    assert.equal(await readFile(file, 'utf8'), original)
    await client.send('Input.insertText', { text: '测试' })
    await client.send('Input.insertText', { text: ' next' })
    await lensText('测试 next')
    const screenshot = await client.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false
    })
    await writeFile(join(repoRootPath, `.benchmarks/electron-selection-handoff-${mode}.png`),
      Buffer.from(screenshot.data, 'base64'))
    await waitForCdpValue(client, `(() => {
      const button = document.querySelector('[data-testid="source-lens-commit"]')
      if (!button || button.disabled) return false
      button.click(); return true
    })()`, { description: `${mode} valid Lens commit` })
    await saved('A document for selection测试 next')
    await press('z', 90, primary)
    await saved(original)
    console.log(`PASS Electron ${mode}: immediate text, deletion, navigation, local Undo/Redo, native IME, exact commit and canonical Undo`)
  } catch (error) {
    if (client) {
      const diagnostic = await client.send('Runtime.evaluate', { returnByValue: true,
        expression: `JSON.stringify({ focus: document.activeElement?.outerHTML,
          lens: document.querySelector('[data-testid="source-lens"]')?.textContent })` }).catch(() => null)
      console.error('Native input diagnostic:', diagnostic?.result?.value)
    }
    console.error(child.readLog()); throw error
  } finally {
    if (client) { await client.send('Browser.close').catch(() => undefined); client.close() }
    await child.dispose()
  }
}
