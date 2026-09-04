import { get } from 'node:http'

const MAX_CDP_TARGET_BYTES = 1_000_000

export function readCdpTargets(port) {
  return new Promise((resolve, reject) => {
    const request = get({
      hostname: '127.0.0.1',
      port,
      path: '/json/list',
      agent: false
    }, (response) => {
      if (
        response.statusCode === undefined ||
        response.statusCode < 200 ||
        response.statusCode >= 300
      ) {
        response.resume()
        reject(new Error(
          `CDP target discovery returned HTTP ${response.statusCode ?? 'unknown'}`
        ))
        return
      }

      response.setEncoding('utf8')
      let body = ''
      response.on('data', (chunk) => {
        body += chunk
        if (body.length > MAX_CDP_TARGET_BYTES) {
          request.destroy(new Error('CDP target discovery response is too large'))
        }
      })
      response.once('end', () => {
        try {
          const targets = JSON.parse(body)
          if (!Array.isArray(targets)) {
            throw new Error('CDP target discovery response must be an array')
          }
          resolve(targets)
        } catch (error) {
          reject(error)
        }
      })
    })
    request.setTimeout(1_000, () => {
      request.destroy(new Error('CDP target discovery timed out'))
    })
    request.once('error', reject)
  })
}

export async function connectCdp(
  webSocketUrl,
  {
    requestTimeoutMs = 15_000,
    WebSocketImpl = globalThis.WebSocket
  } = {}
) {
  const socket = new WebSocketImpl(webSocketUrl)
  await new Promise((resolve, reject) => {
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      callback(value)
    }
    const timeout = setTimeout(() => {
      finish(
        reject,
        new Error(`CDP connection timed out after ${requestTimeoutMs} ms`),
      )
    }, requestTimeoutMs)
    socket.addEventListener('open', () => finish(resolve), { once: true })
    socket.addEventListener('error', (error) => finish(reject, error), { once: true })
  })

  let nextRequestId = 1
  const pendingRequests = new Map()
  const eventListeners = new Map()

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data))
    if (message.id !== undefined) {
      const pending = pendingRequests.get(message.id)
      if (!pending) return
      pendingRequests.delete(message.id)
      clearTimeout(pending.timeout)
      if (message.error) {
        pending.reject(new Error(
          `CDP ${pending.method} failed: ${message.error.message ?? 'unknown error'}`
        ))
      } else {
        pending.resolve(message.result)
      }
      return
    }

    for (const listener of eventListeners.get(message.method) ?? []) {
      listener(message.params)
    }
  })
  socket.addEventListener('close', () => {
    const error = new Error('Chrome DevTools Protocol connection closed')
    for (const pending of pendingRequests.values()) {
      clearTimeout(pending.timeout)
      pending.reject(error)
    }
    pendingRequests.clear()
  })

  function send(method, params = {}) {
    const id = nextRequestId
    nextRequestId += 1
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (!pendingRequests.delete(id)) return
        reject(new Error(
          `CDP ${method} timed out after ${requestTimeoutMs} ms`,
        ))
      }, requestTimeoutMs)
      pendingRequests.set(id, { method, resolve, reject, timeout })
      try {
        socket.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        clearTimeout(timeout)
        pendingRequests.delete(id)
        reject(error)
      }
    })
  }

  function on(method, listener) {
    const listeners = eventListeners.get(method) ?? new Set()
    listeners.add(listener)
    eventListeners.set(method, listeners)
    return () => listeners.delete(listener)
  }

  function close() {
    socket.close()
  }

  return { send, on, close }
}

export async function evaluateCdp(client, expression) {
  const response = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  })
  if (response.exceptionDetails) {
    throw new Error(
      response.exceptionDetails.exception?.description ??
      response.exceptionDetails.text ??
      'Runtime.evaluate failed'
    )
  }
  return response.result?.value
}

export async function waitForCdpValue(
  client,
  expression,
  {
    timeoutMs = 15_000,
    pollIntervalMs = 25,
    description = expression
  } = {}
) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await evaluateCdp(client, expression)
    if (value) return value
    await delay(pollIntervalMs)
  }
  throw new Error(`Timed out waiting for ${description}`)
}

export function delay(durationMs) {
  return new Promise((resolve) => setTimeout(resolve, durationMs))
}
