import {
  closeSync,
  mkdirSync,
  openSync,
  writeSync
} from 'node:fs'
import { dirname, join } from 'node:path'

export function createElectronTracePath(rootPath, fixtureId) {
  const timestamp = new Date().toISOString().replaceAll(':', '-')
  return join(rootPath, `${fixtureId}-${timestamp}.json.gz`)
}

export async function startElectronTrace(client) {
  await client.send('Tracing.start', {
    transferMode: 'ReturnAsStream',
    streamFormat: 'json',
    streamCompression: 'gzip',
    traceConfig: {
      recordMode: 'recordUntilFull',
      includedCategories: [
        'blink.user_timing',
        'devtools.timeline'
      ]
    }
  })
}

export async function stopElectronTrace(client, path) {
  const completion = waitForCdpEvent(client, 'Tracing.tracingComplete', 15_000)
  await client.send('Tracing.end')
  const event = await completion
  if (!event?.stream) {
    throw new Error('Electron trace completed without a readable stream')
  }

  mkdirSync(dirname(path), { recursive: true })
  const file = openSync(path, 'w')
  let emptyReads = 0
  let writtenBytes = 0
  try {
    for (;;) {
      const result = await client.send('IO.read', { handle: event.stream })
      const contents = result.base64Encoded
        ? Buffer.from(result.data, 'base64')
        : Buffer.from(result.data, 'binary')
      if (contents.byteLength > 0) {
        writeSync(file, contents)
        writtenBytes += contents.byteLength
        if (writtenBytes > 512 * 1024 * 1024) {
          throw new Error('Electron trace exceeded the 512 MiB compressed limit')
        }
        emptyReads = 0
      } else {
        emptyReads += 1
        if (emptyReads >= 3 && !result.eof) {
          throw new Error('Electron trace stream stopped making progress')
        }
      }
      if (result.eof) break
    }
  } finally {
    closeSync(file)
    await client.send('IO.close', { handle: event.stream }).catch(() => undefined)
  }
}

function waitForCdpEvent(client, method, timeoutMs) {
  return new Promise((resolveEvent, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe()
      reject(new Error(`Timed out waiting for CDP event ${method}`))
    }, timeoutMs)
    const unsubscribe = client.on(method, (event) => {
      clearTimeout(timeout)
      unsubscribe()
      resolveEvent(event)
    })
  })
}
