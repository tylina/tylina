import { createServer } from 'node:net'

import { delay, readCdpTargets } from './cdp-client.mjs'

export async function waitForDevtoolsTarget(port, child) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (
      child.process.exitCode !== null ||
      child.process.signalCode !== null
    ) {
      throw new Error('Electron exited before exposing a DevTools target')
    }
    try {
      const targets = await readCdpTargets(port)
      const target = targets.find(
        (candidate) =>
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

export function reserveLoopbackPort() {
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
