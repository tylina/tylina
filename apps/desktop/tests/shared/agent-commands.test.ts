import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import { createTylinaCommandClient, createTylinaCommandRegistry } from '@tylina/agent-tools/commands'
import { registerAgentFileTools } from '@tylina/agent-tools/files'
import { createTylinaToolDefinitions } from '@tylina/agent-tools/catalog'

test('one command entry discovers only available schemas and preserves images, errors and cancellation', async () => {
  const operations = new ToolRegistry()
  const execute = vi.fn(async () => ({ isError: true, content: [{ type: 'image' as const, data: 'AA==', mimeType: 'image/png' }] }))
  operations.registerTool('tylina_render_page', { description: 'Render a page', inputSchema: z.object({ page: z.number().min(1) }),
    annotations: { title: 'Render', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }, execute)
  const registry = createTylinaCommandRegistry(operations.definitions(), operations.call.bind(operations))
  expect(registry.definitions().map((tool) => tool.name)).toEqual(['tylina'])
  const client = createTylinaCommandClient(registry.call.bind(registry))
  expect(await client.query('help')).toMatchObject({ commands: [{ command: 'render.page', readOnly: true }] })
  expect(await client.query('help', { command: 'render.page' })).toMatchObject({ inputSchema: { required: ['page'] } })
  await expect(client.execute('file.write')).rejects.toThrow('Unavailable')
  await expect(client.execute('render.page', { page: 0 })).rejects.toThrow()
  expect(execute).not.toHaveBeenCalled()
  const signal = AbortSignal.abort(new Error('Document closed'))
  await expect(client.execute('render.page', { page: 1 }, { signal })).rejects.toThrow('Document closed')
  expect(execute).not.toHaveBeenCalled()
  expect(await client.execute('render.page', { page: 1 })).toMatchObject({ isError: true, content: [{ type: 'image' }] })
})

test('precise edits validate the complete original snapshot before one canonical write', async () => {
  const registry = new ToolRegistry()
  const sha256 = 'a'.repeat(64)
  const writeText = vi.fn(async () => ({ applied: true }))
  const mutated = vi.fn()
  registerAgentFileTools(registry, {
    read: async () => ({ file: 'main.typ', sha256, text: '标题 😀\r\nbody', bytes: new Uint8Array() }),
    list: () => [], apply: vi.fn(), writeText
  }, mutated)
  const call = (edits: object[], expectedSha256 = sha256) => registry.call('tylina_edit_file', { file: 'main.typ', expectedSha256, edits })
  await expect(call([{ start: 8, end: 12, text: 'changed' }], 'b'.repeat(64))).rejects.toThrow(/changed|stale/i)
  await expect(call([{ start: 4, end: 5, text: 'x' }])).rejects.toThrow(/surrogate|Unicode/i)
  await expect(call([{ start: 0, end: 2, text: 'a' }, { start: 1, end: 3, text: 'b' }])).rejects.toThrow(/overlap/i)
  expect(writeText).not.toHaveBeenCalled()
  await call([{ start: 7, end: 11, text: 'changed' }, { start: 0, end: 2, text: 'Title' }])
  expect(writeText).toHaveBeenCalledWith('main.typ', 'Title 😀\r\nchanged', sha256, expect.any(AbortSignal))
  expect(mutated).toHaveBeenCalledTimes(1)
})

test('Skill discovery is a command and reads no Skill bodies', async () => {
  const call = vi.fn()
  const registry = createTylinaCommandRegistry(createTylinaToolDefinitions(), call)
  expect(registry.definitions().map((tool) => tool.name)).toEqual(['tylina'])
  const result = await registry.call('tylina', { command: 'skill.list' })
  expect(result.structuredContent).toMatchObject({ skills: expect.arrayContaining([
    { id: 'typst-slides', path: 'typst-slides/SKILL.md' }, { id: 'typst-cv', path: 'typst-cv/SKILL.md' }
  ]) })
  expect(call).not.toHaveBeenCalled()
  expect((await registry.call('tylina', { command: 'help', args: { command: 'skill.list' } })).structuredContent)
    .toMatchObject({ command: 'skill.list', annotations: { readOnlyHint: true } })
})
