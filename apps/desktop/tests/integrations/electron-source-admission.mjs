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
const temporary = await mkdtemp(join(tmpdir(), 'tylina-source-admission-'))
const workspacePath = join(temporary, 'workspace')
const userDataPath = join(temporary, 'user-data')
await mkdir(workspacePath); await mkdir(userDataPath)
const file = join(workspacePath, 'main.typ')
const source = '\ufeff= Native import\r\n\n中文.\rTail.\n'
await writeFile(file, source)
seedElectronWorkspaceSession({ fixture: { name: 'Mixed source', source }, mainFilePath: file,
  mode: 'split', userDataPath, workspacePath })
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchBenchmarkElectron({ electronMode: 'preview', repoRootPath,
  sidecarPath: join(repoRootPath, 'target/release', process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'),
  userDataPath, remoteDebuggingPort })
let client
try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Page.enable'); await client.send('Page.bringToFront')
  const ready = () => waitForCdpValue(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    return root?.dataset.compileStatus === 'success' && !!document.querySelector('[data-testid="monaco-source-editor"]')
  })()`, { timeoutMs: 60_000, description: 'compiled imported mixed source in Electron Split' })
  await ready()
  assert.equal(await readFile(file, 'utf8'), source)
  await waitForCdpValue(client, `(() => {
    const root = document.querySelector('[data-testid="monaco-source-editor"]')
    root?.querySelector('[role="textbox"]')?.focus()
    return root?.contains(document.activeElement)
  })()`, { timeoutMs: 5_000, description: 'native source input focus' })
  const mac = process.platform === 'darwin'
  await dispatchKey(client, { key: mac ? 'ArrowDown' : 'End', code: mac ? 'ArrowDown' : 'End',
    windowsVirtualKeyCode: mac ? 40 : 35, modifiers: mac ? 4 : 2 })
  await client.send('Input.insertText', { text: 'Added' })
  const saved = async (expected) => {
    let actual
    for (let attempt = 0; attempt < 300; attempt++) {
      actual = await readFile(file, 'utf8').catch((error) => { if (error.code === 'ENOENT') return null; throw error })
      if (actual === expected) return
      await delay(30)
    }
    assert.equal(actual, expected)
  }
  await saved(source + 'Added')
  await dispatchKey(client, { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: mac ? 4 : 2 })
  await saved(source)
  let stopLoad; let loadTimeout
  const loaded = new Promise((resolve, reject) => {
    loadTimeout = setTimeout(() => reject(new Error('Electron reload did not finish')), 30_000)
    stopLoad = client.on('Page.loadEventFired', resolve)
  })
  try { await Promise.all([client.send('Page.reload'), loaded]) }
  finally { clearTimeout(loadTimeout); stopLoad() }
  await ready()
  assert.equal(await readFile(file, 'utf8'), source)
  await client.send('Page.bringToFront')
  const screenshot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  await writeFile(join(repoRootPath, '.benchmarks/electron-source-admission.png'), Buffer.from(screenshot.data, 'base64'))
  console.log('PASS Electron: initial mixed source, real compilation, input, Undo, reload and exact disk bytes')
} catch (error) {
  console.error(child.readLog()); throw error
} finally {
  if (client) { await client.send('Browser.close').catch(() => undefined); client.close() }
  await child.dispose(); await rm(temporary, { recursive: true, force: true })
}
