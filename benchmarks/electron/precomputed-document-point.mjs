import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'

import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { firstSelectableFixtureMarkerOffset } from './edit-target.mjs'

export async function precomputeFixtureDocumentPoint({
  fixture,
  sidecarPath
}) {
  const sidecar = createIsolatedSidecar(sidecarPath)
  const rootPath = fixture.workspaceRoot ?? fixture.path
  const offset = firstSelectableFixtureMarkerOffset(
    fixture.editOffset,
    fixture.editMarker.length
  )

  try {
    const response = await sidecar.request({
      workspace: {
        rootPath,
        mainFilePath: fixture.path,
        allowWorkspaceDisk: true,
        diskRevision: `benchmark:${fixture.sourceSha256}`,
        sourceRevision: 0,
        files: [{ path: fixture.path, contents: fixture.source }],
        resources: []
      },
      query: {
        kind: 'sourceOffsetToRenderedPositions',
        filePath: fixture.path,
        offset: Buffer.byteLength(fixture.source.slice(0, offset), 'utf8')
      }
    })
    const positions = response.positions
    if (!Array.isArray(positions) || positions.length === 0) {
      throw new Error('The isolated sidecar returned no rendered marker position')
    }
    const position = positions.find((candidate) => candidate.kind === 'text') ?? positions[0]
    return {
      pageIndex: position.pageIndex,
      pagePoint: {
        x: position.x,
        y: position.y - position.height / 2
      }
    }
  } finally {
    await sidecar.dispose()
  }
}

export async function focusPrecomputedDocumentPoint(client, point) {
  const clientPoint = await resolvePrecomputedClientPoint(client, point)
  const previousEventCount = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.length'
  )
  const startedAt = performance.now()
  await dispatchClick(client, clientPoint.x, clientPoint.y)
  const selected = await waitForCdpValue(client, `(() => {
    const events = window.__tylinaBenchmark.events
    for (let index = ${previousEventCount}; index < events.length; index += 1) {
      const range = events[index]?.detail?.selectedSourceRange
      if (range) {
        return {
          eventCount: index + 1,
          start: range.start.offset,
          end: range.end.offset
        }
      }
    }
    return null
  })()`, {
    timeoutMs: 15_000,
    pollIntervalMs: 2,
    description: 'the cold Document point target state'
  })
  const targetStateMs = performance.now() - startedAt
  const visible = await waitForCdpValue(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const primary = document.querySelector(
      '[data-testid="source-caret"][data-primary="true"], ' +
      '[data-testid="source-selection-box"][data-primary="true"]'
    )
    const rect = primary?.getBoundingClientRect()
    const pageIndex = primary?.closest?.('.typstPage[data-page-index]')
      ?.getAttribute('data-page-index')
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    const isVisible = Boolean(
      rect && (rect.width > 0 || rect.height > 0) &&
      rect.right >= 0 && rect.left <= window.innerWidth &&
      rect.bottom >= 0 && rect.top <= window.innerHeight
    )
    return isVisible && document.activeElement === bridge
      ? {
          pageIndex,
          eventCount: window.__tylinaBenchmark.events.length,
          selectedRange: detail?.selectedSourceRange
            ? [
                detail.selectedSourceRange.start.offset,
                detail.selectedSourceRange.end.offset
              ]
            : null
        }
      : null
  })()`, {
    timeoutMs: 15_000,
    pollIntervalMs: 2,
    description: 'the cold Document point visible feedback'
  })
  return {
    ...clientPoint,
    targetStateMs,
    visibleFeedbackMs: performance.now() - startedAt,
    selectedRange: [selected.start, selected.end],
    visibleRange: visible.selectedRange,
    visiblePageIndex: visible.pageIndex === null
      ? null
      : Number(visible.pageIndex)
  }
}

async function resolvePrecomputedClientPoint(client, point) {
  return waitForCdpValue(client, `(async () => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const page = detail?.pageMetadata?.find(
      (candidate) => candidate.pageIndex === ${point.pageIndex}
    )
    if (!page) return null
    const selector = '.typstPage[data-page-index="${point.pageIndex}"]'
    const element = document.querySelector(selector)
    if (!(element instanceof HTMLElement)) return null
    const surface = document.querySelector('[data-testid="document-preview"]')
    if (surface instanceof HTMLElement) {
      const initialRect = element.getBoundingClientRect()
      const surfaceRect = surface.getBoundingClientRect()
      surface.scrollTop +=
        initialRect.top + (${point.pagePoint.y} / page.pageSize.height) * initialRect.height -
        (surfaceRect.top + surface.clientHeight / 2)
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
    }
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = rect.left + (${point.pagePoint.x} / page.pageSize.width) * rect.width
    const y = rect.top + (${point.pagePoint.y} / page.pageSize.height) * rect.height
    if (x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight) {
      return null
    }
    return {
      x,
      y,
      pageIndex: ${point.pageIndex},
      pagePoint: ${JSON.stringify(point.pagePoint)}
    }
  })()`, {
    timeoutMs: 5_000,
    pollIntervalMs: 16,
    description: 'the precomputed Document point in the mounted preview'
  })
}

async function dispatchClick(client, x, y) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

function createIsolatedSidecar(sidecarPath) {
  const child = spawn(sidecarPath, ['--serve'], {
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stdout = ''
  let stderr = ''
  let nextId = 1
  let closed = false
  const pending = new Map()

  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  child.stdout.on('data', (chunk) => {
    stdout += chunk
    for (;;) {
      const lineEnd = stdout.indexOf('\n')
      if (lineEnd < 0) break
      const line = stdout.slice(0, lineEnd)
      stdout = stdout.slice(lineEnd + 1)
      if (!line.trim()) continue
      const response = JSON.parse(line)
      const request = pending.get(response.id)
      if (!request) continue
      pending.delete(response.id)
      if (response.error) request.reject(new Error(response.error))
      else request.resolve(response.result)
    }
  })
  child.on('error', rejectAll)
  child.on('close', (code, signal) => {
    closed = true
    if (pending.size === 0) return
    rejectAll(new Error(
      `Isolated sidecar exited with code ${code ?? 'null'} and ` +
      `signal ${signal ?? 'null'}\n${stderr.trim()}`
    ))
  })

  function rejectAll(error) {
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }

  function request(payload) {
    if (closed) return Promise.reject(new Error('Isolated sidecar is closed'))
    const id = nextId++
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`, (error) => {
        if (!error) return
        pending.delete(id)
        reject(error)
      })
    })
  }

  async function dispose() {
    if (closed) return
    closed = true
    child.stdin.end()
    child.kill()
    await new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve()
        return
      }
      child.once('close', resolve)
    })
  }

  return { request, dispose }
}
