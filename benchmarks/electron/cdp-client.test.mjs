import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { readCdpTargets } from './cdp-client.mjs'

test('reads loopback CDP targets without consulting HTTP proxy settings', async () => {
  const server = createServer((request, response) => {
    assert.equal(request.url, '/json/list')
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify([{
      type: 'page',
      webSocketDebuggerUrl: 'ws://127.0.0.1/devtools/page/1'
    }]))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.notEqual(address, null)
  assert.equal(typeof address, 'object')

  try {
    const targets = await readCdpTargets(address.port)
    assert.deepEqual(targets, [{
      type: 'page',
      webSocketDebuggerUrl: 'ws://127.0.0.1/devtools/page/1'
    }])
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
})
