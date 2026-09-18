import { expect, test } from 'vitest'
import { batchDependencyError, canonicalCommand, type ToolBatchCall } from '../src/batch-dependencies'
import { ToolRegistry } from '../src/registry'
import { z } from 'zod'

const call = (command: string, id = command): ToolBatchCall => ({
  id,
  name: 'tylina',
  input: { command, args: {} }
})

test('recognizes aggregate and direct command names', () => {
  expect(canonicalCommand(call('skill.read'))).toBe('skill.read')
  expect(canonicalCommand({ name: 'tylina_render_page', input: {}, id: 'page' })).toBe('render.page')
  expect(canonicalCommand({ name: 'read', input: {}, id: 'read' })).toBeNull()
})

test('defers only calls with a declared result dependency', () => {
  const calls = [call('skill.read', 'skill'), call('template.list', 'templates'), call('workspace.info', 'info')]
  expect(batchDependencyError(calls, 0)).toBeNull()
  expect(batchDependencyError(calls, 1)).toContain('wait for its result')
  expect(batchDependencyError(calls, 2)).toBeNull()
  expect(batchDependencyError([call('template.list'), call('template.inspect')], 1)).toContain('exact returned spec')
  expect(batchDependencyError([call('render.summary'), call('render.page')], 1)).toContain('page-count')
  // A recipe read emitted after an inspection is independent of that
  // inspection; the inspection can use a template.list result from an
  // earlier response and must not be deferred again.
  expect(batchDependencyError([call('template.inspect'), call('skill.read')], 0)).toBeNull()
})

test('ToolRegistry turns an early dependent call into a retryable tool result', async () => {
  const registry = new ToolRegistry()
  let executed = 0
  registry.registerTool('tylina', {
    description: 'test', inputSchema: z.object({ command: z.string(), args: z.record(z.string(), z.unknown()) }),
    annotations: { title: 'Test', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async () => { executed++; return { content: [{ type: 'text', text: 'ran' }] } })
  const calls = [call('skill.read', 'skill'), call('template.list', 'templates')]
  const result = await registry.call('tylina', calls[1]!.input, { batch: { calls, currentIndex: 1 } })
  expect(result.isError).toBe(true)
  expect(result.content[0]).toMatchObject({ type: 'text' })
  expect(result.content[0]?.type === 'text' ? result.content[0].text : '').toContain('Tool deferred')
  expect(executed).toBe(0)
})

test('registry leaves independent discovery decisions to the tool owner', async () => {
  const registry = new ToolRegistry()
  registry.registerTool('tylina', {
    description: 'test',
    inputSchema: z.object({
      command: z.string(),
      args: z.record(z.string(), z.unknown()).default({})
    }).strict(),
    annotations: {
      title: 'Test', readOnlyHint: true, destructiveHint: false,
      idempotentHint: true, openWorldHint: false
    }
  }, async ({ command, args }) => {
    return {
      structuredContent: { available: true, spec: args.spec },
      content: [{ type: 'text', text: command }]
    }
  })
  await expect(registry.call('tylina', {
    command: 'template.inspect', args: { spec: 'demo:0.1.0' }
  })).resolves.toMatchObject({
    structuredContent: { available: true, spec: 'demo:0.1.0' }
  })
})
