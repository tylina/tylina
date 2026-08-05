#!/usr/bin/env node

import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import crossSpawn from 'cross-spawn'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import {
  connectCdp,
  delay,
  evaluateCdp,
  readCdpTargets,
  waitForCdpValue
} from './cdp-client.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { createElectronViteCommand } from './preview-command.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const temporaryRootPath = await mkdtemp(join(tmpdir(), 'tylina-update-smoke-'))
const userDataPath = join(temporaryRootPath, 'user-data')
const screenshotPath = process.env.TYLINA_UPDATE_SCREENSHOT?.trim() ||
  join(tmpdir(), `tylina-update-${process.pid}.png`)
const manifest = {
  schemaVersion: 1,
  channel: 'stable',
  version: '0.3.0',
  downloadUrl: 'https://tylina.github.io/download/',
  releaseNotesUrl:
    'https://github.com/tylina/tylina-issues/releases/tag/v0.3.0',
  highlights: {
    en: ['Faster document editing in large workspaces.'],
    'zh-CN': ['大型工作区中的文档编辑更流畅。']
  }
}
const manifestServer = await startManifestServer(manifest)
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchElectron({
  userDataPath,
  remoteDebuggingPort,
  manifestUrl: manifestServer.url
})
let client

try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Page.bringToFront')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 900,
    height: 640,
    deviceScaleFactor: 1,
    mobile: false
  })
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('[data-testid="tylina-root"]'))`,
    { timeoutMs: 60_000, description: 'the Tylina editor window' }
  )
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.applicationUpdateNotice'))`,
    { timeoutMs: 12_000, description: 'the background update notice' }
  )

  const layout = await evaluateCdp(client, `(() => {
    const notice = document.querySelector('.applicationUpdateNotice')
    const rect = notice?.getBoundingClientRect()
    return {
      rect: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom
      } : null,
      viewport: [window.innerWidth, window.innerHeight],
      text: notice?.textContent ?? '',
      downloadUrl: notice?.querySelector(
        'a[href="https://tylina.github.io/download/"]'
      )?.getAttribute('href') ?? null,
      releaseNotesUrl: notice?.querySelector(
        'a[href*="/releases/tag/v0.3.0"]'
      )?.getAttribute('href') ?? null,
      overflowX: notice ? notice.scrollWidth - notice.clientWidth : null
    }
  })()`)
  assertUpdateLayout(layout)
  await captureScreenshot(client, screenshotPath)

  await evaluateCdp(client, `document.querySelector(
    '.applicationUpdateNoticeSkip'
  )?.click()`)
  await waitForCdpValue(
    client,
    `!document.querySelector('.applicationUpdateNotice')`,
    { timeoutMs: 3_000, description: 'the skipped update notice to close' }
  )
  const persisted = JSON.parse(await readFile(
    join(userDataPath, 'v1', 'updates.json'),
    'utf8'
  ))
  if (persisted.skippedVersion !== '0.3.0') {
    throw new Error(`Unexpected update preferences: ${JSON.stringify(persisted)}`)
  }
  console.log(JSON.stringify({ layout, persisted, screenshotPath }, null, 2))
} catch (error) {
  throw new Error(
    `${error instanceof Error ? error.message : String(error)}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => undefined)
    client.close()
  }
  await child.dispose()
  await manifestServer.close()
  await removeTemporaryRoot(temporaryRootPath)
}

function assertUpdateLayout(layout) {
  if (
    !layout.rect ||
    layout.rect.left < 0 ||
    layout.rect.top < 0 ||
    layout.rect.right > layout.viewport[0] + 1 ||
    layout.rect.bottom > layout.viewport[1] + 1 ||
    layout.overflowX > 1 ||
    !layout.text.includes('0.3.0') ||
    !(
      layout.text.includes('Faster document editing') ||
      layout.text.includes('大型工作区中的文档编辑更流畅')
    ) ||
    layout.downloadUrl !== 'https://tylina.github.io/download/' ||
    !layout.releaseNotesUrl
  ) {
    throw new Error(`Unexpected update notice layout: ${JSON.stringify(layout)}`)
  }
}

function startManifestServer(value) {
  return new Promise((resolveServer, reject) => {
    const server = createServer((_request, response) => {
      response.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store'
      })
      response.end(JSON.stringify(value))
    })
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : null
      if (!port) {
        server.close()
        reject(new Error('Cannot reserve an update manifest port'))
        return
      }
      resolveServer({
        url: `http://127.0.0.1:${port}/updates/stable.json`,
        close: () => new Promise((resolveClose) => server.close(resolveClose))
      })
    })
  })
}

async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
}

function launchElectron({ userDataPath, remoteDebuggingPort, manifestUrl }) {
  const command = createElectronViteCommand({
    mode: 'preview',
    remoteDebuggingPort
  })
  const processHandle = crossSpawn(command.command, command.args, {
    cwd: repoRootPath,
    env: {
      ...process.env,
      TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
      TYLINA_TINYMIST_SIDECAR: sidecarPath,
      TYLINA_USER_DATA_DIR: userDataPath,
      TYLINA_UPDATE_MANIFEST_URL: manifestUrl
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let log = ''
  let disposed = false
  for (const stream of [processHandle.stdout, processHandle.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      log = `${log}${chunk}`.slice(-40_000)
    })
  }
  return {
    process: processHandle,
    readLog: () => log.trim(),
    async dispose() {
      if (disposed) return
      disposed = true
      await stopChildProcess(processHandle)
    }
  }
}

async function waitForDevtoolsTarget(port, child) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.process.exitCode !== null || child.process.signalCode !== null) {
      throw new Error('Electron exited before exposing a DevTools target')
    }
    try {
      const targets = await readCdpTargets(port)
      const target = targets.find((candidate) =>
        candidate.type === 'page' &&
        candidate.webSocketDebuggerUrl &&
        !candidate.url.startsWith('devtools://')
      )
      if (target) return target
    } catch {
      // The debugging endpoint is not listening yet.
    }
    await delay(100)
  }
  throw new Error('Timed out waiting for the Electron DevTools target')
}

function reserveLoopbackPort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : null
      server.close((error) => {
        if (error) reject(error)
        else if (!port) reject(new Error('Cannot reserve a loopback port'))
        else resolvePort(port)
      })
    })
  })
}

async function removeTemporaryRoot(path) {
  const expectedPrefix = join(tmpdir(), 'tylina-update-smoke-')
  if (!path.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke-test path: ${path}`)
  }
  await rm(path, { recursive: true, force: true })
}
