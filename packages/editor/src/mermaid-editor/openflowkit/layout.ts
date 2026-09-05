import ElkConstructor, { type ELK, type ElkNode } from 'elkjs/lib/elk-api'
import ELKWorker from 'elkjs/lib/elk-worker.min.js?worker'

import {
  buildOpenFlowKitElkGraph,
  collectOpenFlowKitElkPositions,
  fallbackOpenFlowKitPositions
} from './layout-graph'
import type { OpenFlowKitDiagram } from './model'

const LAYOUT_TIMEOUT_MS = 5_000
let engine: ELK | null = null
let idleTimer: number | null = null
let activeLayouts = 0

function scheduleIdleStop(): void {
  if (activeLayouts > 0) return
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    engine?.terminateWorker()
    engine = null
    idleTimer = null
  }, 15_000)
}

function layoutEngine(): ELK {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer)
    idleTimer = null
  }
  if (engine) return engine
  engine = new ElkConstructor({ workerFactory: () => new ELKWorker() })
  return engine
}

export async function layoutOpenFlowKitDiagram(
  diagram: OpenFlowKitDiagram
): Promise<Record<string, { x: number; y: number }>> {
  if (diagram.nodes.length === 0) return {}
  activeLayouts += 1
  try {
    const layout = await withTimeout<ElkNode>(
      layoutEngine().layout(buildOpenFlowKitElkGraph(diagram)),
      LAYOUT_TIMEOUT_MS
    )
    return collectOpenFlowKitElkPositions(layout)
  } catch {
    engine?.terminateWorker()
    engine = null
    return fallbackOpenFlowKitPositions(diagram)
  } finally {
    activeLayouts -= 1
    scheduleIdleStop()
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('OpenFlowKit layout timed out')),
      timeoutMs
    )
    void promise.then((value) => {
      window.clearTimeout(timer)
      resolve(value)
    }, (error) => {
      window.clearTimeout(timer)
      reject(error)
    })
  })
}
