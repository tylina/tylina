import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import { connectCdp, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { seedElectronWorkspaceSession } from './workspace-session-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) throw new Error('A native Tylina sidecar is required')

const tempPrefix = join(tmpdir(), 'tylina-monaco-locale-')
const root = await mkdtemp(tempPrefix)
const workspacePath = join(root, 'workspace')
const userDataPath = join(root, 'user-data')
const mainFilePath = join(workspacePath, 'main.typ')
const source = '= Tylina locale smoke\n\n' +
  Array.from({ length: 12 }, (_, index) => `Test line ${index + 1}.\n`).join('')
await mkdir(workspacePath)
await mkdir(userDataPath)
await writeFile(mainFilePath, source, 'utf8')
seedElectronWorkspaceSession({
  fixture: { name: 'Tylina locale smoke', source },
  mainFilePath,
  mode: 'split',
  userDataPath,
  workspacePath
})
const port = await reserveLoopbackPort()
const child = launchBenchmarkElectron({
  electronMode: 'preview',
  repoRootPath,
  sidecarPath,
  mainFilePath: null,
  userDataPath,
  remoteDebuggingPort: port
})
let client
const sourceLine = '.splitSurface .sourcePaneShell .monaco-editor .view-lines .view-line'

try {
  const target = await waitForDevtoolsTarget(port, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Page.bringToFront')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1400, height: 900, deviceScaleFactor: 1, mobile: false
  })

  for (const [locale, labels] of [
    ['zh-CN', ['剪切', '复制', '粘贴']],
    ['en', ['Cut', 'Copy', 'Paste']]
  ]) {
    await waitForSource()
    await evaluateCdp(client, `localStorage.setItem('tylina.locale', ${JSON.stringify(locale)})`)
    await reload()
    await waitForSource()
    const point = await evaluateCdp(client, `(() => {
      const rect = document.querySelectorAll(${JSON.stringify(sourceLine)})[6].getBoundingClientRect()
      return { x: Math.round(rect.left + 15), y: Math.round(rect.top + 8) }
    })()`)
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', ...point, button: 'right', buttons: 2, clickCount: 1
    })
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', ...point, button: 'right', buttons: 0, clickCount: 1
    })
    await waitForCdpValue(client, `(() => {
      const roots = [document]
      const labels = new Set()
      // Monaco renders its built-in menu inside an open shadow root.
      for (const root of roots) {
        for (const node of root.querySelectorAll('*')) if (node.shadowRoot) roots.push(node.shadowRoot)
        for (const node of root.querySelectorAll('.monaco-menu .action-label')) {
          if (node.getClientRects().length) labels.add(node.textContent.trim())
        }
      }
      return document.documentElement.lang === ${JSON.stringify(locale)} &&
        ${JSON.stringify(labels)}.every((label) => labels.has(label))
    })()`, { timeoutMs: 5000, description: `the built-in Monaco menu in ${locale}` })
    console.log(`Verified built-in Monaco menu after ${locale} startup`)
  }
} catch (error) {
  throw new Error(
    `${error instanceof Error ? error.message : String(error)}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => {})
    client.close()
  }
  await child.dispose()
  if (!root.startsWith(tempPrefix)) throw new Error('Unexpected test temporary directory')
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

async function waitForSource() {
  await waitForCdpValue(client,
    `Boolean(document.querySelectorAll(${JSON.stringify(sourceLine)})[6]?.getClientRects().length)`,
    { timeoutMs: 30000, description: 'the seeded Split editor' }
  )
}

async function reload() {
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off()
      reject(new Error('Renderer reload timed out'))
    }, 15000)
    const off = client.on('Page.loadEventFired', () => {
      clearTimeout(timer)
      off()
      resolve()
    })
  })
  await Promise.all([loaded, client.send('Page.reload')])
}
