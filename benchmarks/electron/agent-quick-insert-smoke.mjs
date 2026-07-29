#!/usr/bin/env node
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  rm,
  writeFile
} from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import crossSpawn from 'cross-spawn'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import { createPnpmCommand } from '../lib/suite-command.mjs'
import {
  connectCdp,
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const fixturePath = resolve(
  repoRootPath,
  'apps/desktop/tests/fixtures/acp-resume-agent.mjs'
)
const temporaryRootPath = await mkdtemp(
  join(tmpdir(), 'tylina-agent-quick-insert-smoke-')
)
const userDataPath = join(temporaryRootPath, 'user-data')
const screenshotPrefix =
  process.env.TYLINA_AGENT_QUICK_INSERT_SCREENSHOT_PREFIX?.trim() ||
  join(tmpdir(), `tylina-agent-quick-insert-${process.pid}`)
const paletteScreenshotPath = `${screenshotPrefix}-palette.png`
const agentScreenshotPath = `${screenshotPrefix}-agent.png`
await writeConfiguredAgent(userDataPath)
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchElectron({ userDataPath, remoteDebuggingPort })
let client

try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Page.bringToFront')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1180,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false
  })
  await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      return Boolean(
        root?.dataset.compileStatus === 'success' &&
        document.querySelector('.typstIncrementalSvgRoot svg') &&
        document.querySelector('[data-testid="document-blank-line-insert"]')
      )
    })()`,
    { timeoutMs: 60_000, description: 'the empty Draft insertion point' }
  )

  await evaluateCdp(client, `(() => {
    localStorage.setItem(
      'tylina.workspaceAgent.preferredAgentId',
      'configured-fixture'
    )
    window.dispatchEvent(
      new Event('tylina:workspace-agent:preferred-agent-change')
    )
    document.querySelector(
      '[data-testid="document-blank-line-insert"]'
    )?.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '.quickInsertPalette[data-invocation="blank-line"] [data-category="ai"]'
    ))`,
    { timeoutMs: 5_000, description: 'Agent Skills in blank-line Quick Insert' }
  )
  await evaluateCdp(client, `document.querySelector(
    '.quickInsertPalette [data-category="ai"]'
  )?.scrollIntoView({ block: 'nearest' })`)
  const paletteLayout = await evaluateCdp(client, `(() => {
    const palette = document.querySelector('.quickInsertPalette')
    const results = document.querySelector('.quickInsertResults')
    const group = palette?.querySelector('[data-category="ai"]')
    const skills = [...(group?.querySelectorAll('[data-agent-skill-id]') ?? [])]
    const rect = palette?.getBoundingClientRect()
    return {
      invocation: palette?.getAttribute('data-invocation') ?? null,
      viewport: [window.innerWidth, window.innerHeight],
      palette: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height
      } : null,
      paletteOverflowX: palette
        ? palette.scrollWidth - palette.clientWidth
        : null,
      resultsOverflowX: results
        ? results.scrollWidth - results.clientWidth
        : null,
      groupOverflowX: group
        ? group.scrollWidth - group.clientWidth
        : null,
      skillCount: skills.length,
      skillIds: skills.map((skill) => skill.dataset.agentSkillId),
      skillOverflowX: skills.map(
        (skill) => skill.scrollWidth - skill.clientWidth
      ),
      hint: group?.querySelector('.quickInsertGroupHint')?.textContent?.trim() ?? '',
      continueLabel: group?.querySelector(
        '[data-agent-skill-id="continue-writing"]'
      )?.textContent?.trim() ?? ''
    }
  })()`)
  assertPaletteLayout(paletteLayout)
  await captureScreenshot(client, paletteScreenshotPath)

  await evaluateCdp(client, `document.querySelector(
    '[data-agent-skill-id="continue-writing"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `(() => {
      const dock = document.querySelector(
        '.workspaceAgentDockFrame[data-visible="true"]'
      )
      const attachment = dock?.querySelector(
        '.workspaceAgentComposerContext[data-kind="insertion-point"]'
      )
      const skill = dock?.querySelector(
        '[data-agent-selected-skill="continue-writing"]'
      )
      const prompt = dock?.querySelector('.workspaceAgentComposer textarea')
      return Boolean(
        attachment &&
        skill &&
        prompt &&
        !prompt.disabled &&
        prompt.value.trim().length > 0
      )
    })()`,
    { timeoutMs: 15_000, description: 'the editable Agent insertion draft' }
  )
  await delay(250)
  const agentLayout = await evaluateCdp(client, `(() => {
    const frame = document.querySelector(
      '.workspaceAgentDockFrame[data-visible="true"]'
    )
    const dock = frame?.querySelector('.workspaceAgentDock')
    const composer = dock?.querySelector('.workspaceAgentComposer')
    const attachment = composer?.querySelector(
      '.workspaceAgentComposerContext[data-kind="insertion-point"]'
    )
    const prompt = composer?.querySelector('textarea')
    const rect = frame?.getBoundingClientRect()
    return {
      viewport: [window.innerWidth, window.innerHeight],
      frame: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width
      } : null,
      frameOverflowX: frame
        ? frame.scrollWidth - frame.clientWidth
        : null,
      dockOverflowX: dock
        ? dock.scrollWidth - dock.clientWidth
        : null,
      composerOverflowX: composer
        ? composer.scrollWidth - composer.clientWidth
        : null,
      status: frame?.getAttribute('data-status') ?? null,
      context: dock?.querySelector('.workspaceAgentWelcome')
        ?.getAttribute('data-context') ?? null,
      attachmentText: attachment?.textContent?.trim() ?? '',
      skillSelected: Boolean(dock?.querySelector(
        '[data-agent-selected-skill="continue-writing"]'
      )),
      prompt: prompt?.value ?? '',
      promptFocused: document.activeElement === prompt,
      userMessageCount: dock?.querySelectorAll(
        '.workspaceAgentMessage[data-role="user"]'
      ).length ?? -1,
      leakedSourceAnchors:
        (dock?.textContent ?? '').includes('sourceBefore') ||
        (dock?.textContent ?? '').includes('sourceAfter')
    }
  })()`)
  assertAgentLayout(agentLayout)
  await captureScreenshot(client, agentScreenshotPath)
  console.log(JSON.stringify({
    palette: paletteLayout,
    agent: agentLayout,
    screenshots: {
      palette: paletteScreenshotPath,
      agent: agentScreenshotPath
    }
  }, null, 2))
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
  await removeTemporaryRoot(temporaryRootPath)
}

async function writeConfiguredAgent(userDataPath) {
  const filePath = join(userDataPath, 'v1', 'agents.json')
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify({
    version: 1,
    agents: [{
      id: 'configured-fixture',
      name: 'Local ACP Fixture',
      command: process.execPath,
      args: [fixturePath]
    }]
  }, null, 2)}\n`, 'utf8')
}

function assertPaletteLayout(layout) {
  if (
    layout.invocation !== 'blank-line' ||
    !layout.palette ||
    layout.palette.left < 0 ||
    layout.palette.top < 0 ||
    layout.palette.right > layout.viewport[0] + 1 ||
    layout.palette.bottom > layout.viewport[1] + 1 ||
    layout.paletteOverflowX > 1 ||
    layout.resultsOverflowX > 1 ||
    layout.groupOverflowX > 1 ||
    layout.skillCount !== 4 ||
    !layout.skillIds.includes('continue-writing') ||
    layout.skillOverflowX.some((overflow) => overflow > 1) ||
    !layout.hint ||
    !layout.continueLabel
  ) {
    throw new Error(`Unexpected Agent Quick Insert layout: ${JSON.stringify(layout)}`)
  }
}

function assertAgentLayout(layout) {
  if (
    !layout.frame ||
    layout.frame.left < 0 ||
    layout.frame.top < 0 ||
    layout.frame.right > layout.viewport[0] + 1 ||
    layout.frame.bottom > layout.viewport[1] + 1 ||
    layout.frameOverflowX > 1 ||
    layout.dockOverflowX > 1 ||
    layout.composerOverflowX > 1 ||
    layout.context !== 'insertion' ||
    !layout.attachmentText.includes('main.typ') ||
    !layout.skillSelected ||
    !layout.prompt.trim() ||
    !layout.promptFocused ||
    layout.userMessageCount !== 0 ||
    layout.leakedSourceAnchors
  ) {
    throw new Error(`Unexpected Agent insertion draft: ${JSON.stringify(layout)}`)
  }
}

async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
}

function launchElectron({ userDataPath, remoteDebuggingPort }) {
  const command = createPnpmCommand([
    '--filter',
    '@tylina/desktop',
    'exec',
    'electron-vite',
    'preview'
  ])
  const processHandle = crossSpawn(command.command, command.args, {
    cwd: repoRootPath,
    env: {
      ...process.env,
      TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
      TYLINA_TINYMIST_SIDECAR: sidecarPath,
      TYLINA_USER_DATA_DIR: userDataPath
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
      if (processHandle.exitCode === null && processHandle.signalCode === null) {
        processHandle.kill('SIGINT')
      }
      await Promise.race([
        new Promise((resolveDispose) =>
          processHandle.once('close', resolveDispose)
        ),
        delay(3_000)
      ])
      if (processHandle.exitCode === null && processHandle.signalCode === null) {
        processHandle.kill('SIGTERM')
      }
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
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) {
        const targets = await response.json()
        const target = targets.find((candidate) =>
          candidate.type === 'page' &&
          candidate.webSocketDebuggerUrl &&
          !candidate.url.startsWith('devtools://')
        )
        if (target) return target
      }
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
  const expectedPrefix = join(tmpdir(), 'tylina-agent-quick-insert-smoke-')
  if (!path.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke-test path: ${path}`)
  }
  await rm(path, { recursive: true, force: true })
}
