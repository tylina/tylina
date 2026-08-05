import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_LINKED_SOURCE_WAIT_MS,
  openAgentWorkspaceLinkInSource
} from './agent-linked-source-interaction.mjs'

test('uses native primary-modifier input and waits for Source in phases', async () => {
  assert.deepEqual(AGENT_LINKED_SOURCE_WAIT_MS, {
    anchor: 10_000,
    mode: 15_000,
    surface: 30_000
  })
  const calls = []
  const client = createClient(calls)

  await openAgentWorkspaceLinkInSource(client, { platform: 'darwin' })

  const pointerCalls = calls.filter((call) =>
    call.method === 'Input.dispatchMouseEvent'
  )
  assert.deepEqual(pointerCalls.map((call) => call.params), [
    {
      type: 'mouseMoved',
      x: 120,
      y: 240,
      modifiers: 4
    },
    {
      type: 'mousePressed',
      x: 120,
      y: 240,
      button: 'left',
      buttons: 1,
      clickCount: 1,
      modifiers: 4
    },
    {
      type: 'mouseReleased',
      x: 120,
      y: 240,
      button: 'left',
      buttons: 0,
      clickCount: 1,
      modifiers: 4
    }
  ])

  const expressions = calls
    .filter((call) => call.method === 'Runtime.evaluate')
    .map((call) => call.params.expression)
  assert.equal(expressions.some((expression) =>
    expression.includes('new MouseEvent')
  ), false)
  assert.equal(expressions.some((expression) =>
    expression.includes('elementFromPoint')
  ), true)
  assert.equal(expressions.some((expression) =>
    expression.includes('mode-split') &&
    !expression.includes('sourcePaneShell')
  ), true)
  assert.equal(expressions.some((expression) =>
    expression.includes('sourcePaneShell') &&
    !expression.includes('mode-split')
  ), true)
})

test('uses Control as the primary modifier away from macOS', async () => {
  const calls = []

  await openAgentWorkspaceLinkInSource(createClient(calls), {
    platform: 'win32'
  })

  const pointerCalls = calls.filter((call) =>
    call.method === 'Input.dispatchMouseEvent'
  )
  assert.deepEqual(
    pointerCalls.map((call) => call.params.modifiers),
    [2, 2, 2]
  )
})

function createClient(calls) {
  return {
    async send(method, params) {
      calls.push({ method, params })
      if (method !== 'Runtime.evaluate') return {}
      const value = params.expression.includes('getBoundingClientRect')
        ? { x: 120, y: 240 }
        : true
      return { result: { value } }
    }
  }
}
