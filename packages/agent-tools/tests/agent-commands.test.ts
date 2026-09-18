import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import { createTylinaCommandClient, createTylinaCommandRegistry } from '@tylina/agent-tools/commands'
import { createWorkspaceFileCommandHandler } from '@tylina/agent-tools/files'
import { registerWorkspaceSaveCommand } from '@tylina/agent-tools/file-command-gateway'
import { createTylinaToolDefinitions } from '@tylina/agent-tools/catalog'

test('one command entry discovers only available schemas and preserves images, errors and cancellation', async () => {
  const operations = new ToolRegistry()
  const execute = vi.fn(async () => ({ isError: true, content: [{ type: 'image' as const, data: 'AA==', mimeType: 'image/png' }] }))
  operations.registerTool('tylina_render_page', { description: 'Render a page', inputSchema: z.object({ page: z.number().min(1) }),
    annotations: { title: 'Render', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }, execute)
  const registry = createTylinaCommandRegistry(operations.definitions(), operations.call.bind(operations))
  expect(registry.definitions().map((tool) => tool.name)).toEqual(['tylina'])
  expect(registry.definitions()[0]?.description).toContain(
    '{"command":"template.list","args":{"query":"name"}}'
  )
  expect(registry.definitions()[0]?.description).toContain(
    'package.inspect uses args.spec and an include array'
  )
  const client = createTylinaCommandClient(registry.call.bind(registry))
  expect(await client.query('help')).toMatchObject({ commands: [{ command: 'render.page', readOnly: true }] })
  expect(await client.query('help', { command: 'render.page' })).toMatchObject({ inputSchema: { required: ['page'] } })
  await expect(client.execute('file.write')).rejects.toThrow()
  await expect(client.execute('render.page', { page: 0 })).rejects.toThrow()
  await expect(client.execute('render.page', {
    page: 1,
    resolution: 288
  })).rejects.toThrow(/unrecognized|unknown|invalid/i)
  expect(execute).not.toHaveBeenCalled()
  const signal = AbortSignal.abort(new Error('Document closed'))
  await expect(client.execute('render.page', { page: 1 }, { signal })).rejects.toThrow('Document closed')
  expect(execute).not.toHaveBeenCalled()
  expect(await client.execute('render.page', { page: 1 })).toMatchObject({ isError: true, content: [{ type: 'image' }] })
})

test('precise edits validate the complete original snapshot before one canonical write', async () => {
  const version = 'current-version'
  const writeText = vi.fn(async () => ({ applied: true }))
  const command = createWorkspaceFileCommandHandler({
    read: async () => ({ file: 'main.typ', version, text: '标题 😀\r\nbody', bytes: new Uint8Array() }),
    list: () => [], apply: vi.fn(), writeText
  })
  const call = (edits: object[], expectedVersion = version) => command({
    kind: 'file-command',
    operation: 'edit',
    args: { file: 'main.typ', expectedVersion, edits }
  })
  await expect(call([{ start: 8, end: 12, text: 'changed' }], 'stale-version')).rejects.toThrow(/changed|stale/i)
  await expect(call([{ start: 4, end: 5, text: 'x' }])).rejects.toThrow(/surrogate|Unicode/i)
  await expect(call([{ start: 0, end: 2, text: 'a' }, { start: 1, end: 3, text: 'b' }])).rejects.toThrow(/overlap/i)
  expect(writeText).not.toHaveBeenCalled()
  await call([{ start: 7, end: 11, text: 'changed' }, { start: 0, end: 2, text: 'Title' }])
  expect(writeText).toHaveBeenCalledWith('main.typ', 'Title 😀\r\nchanged', version, expect.any(AbortSignal))
})

test('Skill discovery publishes standard descriptions without dispatching a document tool', async () => {
  const call = vi.fn()
  const listBundledSkills = vi.fn(async () => [{
    id: 'typst-next-domain',
    path: 'typst-next-domain/SKILL.md',
    description: 'Create documents in the next Typst domain.'
  }])
  const listSkills = vi.fn(async () => [{
    id: 'lab-policy',
    scope: 'workspace' as const,
    path: 'workspace/lab-policy/SKILL.md',
    description: 'Follow this laboratory policy.'
  }])
  const registry = createTylinaCommandRegistry(createTylinaToolDefinitions(), call, {
    listBundledSkills,
    listSkills
  })
  expect(registry.definitions().map((tool) => tool.name)).toEqual(['tylina'])
  const result = await registry.call('tylina', { command: 'skill.list' })
  expect(result.structuredContent).toMatchObject({ skills: expect.arrayContaining([
    { id: 'typst-next-domain', scope: 'bundled', path: 'typst-next-domain/SKILL.md',
      description: 'Create documents in the next Typst domain.' },
    { id: 'lab-policy', scope: 'workspace', path: 'workspace/lab-policy/SKILL.md',
      description: 'Follow this laboratory policy.' }
  ]) })
  expect(result.content[0]).toMatchObject({
    type: 'text',
    text: expect.stringContaining('Create documents in the next Typst domain.')
  })
  expect(call).not.toHaveBeenCalled()
  expect(listBundledSkills).toHaveBeenCalledTimes(1)
  expect(listSkills).toHaveBeenCalledTimes(1)
  expect((await registry.call('tylina', { command: 'help', args: { command: 'skill.list' } })).structuredContent)
    .toMatchObject({ command: 'skill.list', annotations: { readOnlyHint: true } })
})

test('bundled Skill discovery survives an unavailable installed-Skill registry', async () => {
  const registry = createTylinaCommandRegistry(createTylinaToolDefinitions(), vi.fn(), {
    listSkills: vi.fn(async () => { throw new Error('corrupt registry') })
  })
  const result = await registry.call('tylina', { command: 'skill.list' })
  expect(result.structuredContent).toMatchObject({
    installedSkillsAvailable: false,
    skills: expect.arrayContaining([
      expect.objectContaining({ id: 'typst-authoring', scope: 'bundled' })
    ])
  })
})


test('workspace save is discoverable only with a persistence owner and does not invalidate validation', async () => {
  const files = { read: vi.fn(), list: () => [], apply: vi.fn(), writeText: vi.fn() }
  const operations = new ToolRegistry()
  const standalone = createTylinaCommandRegistry(operations.definitions(), operations.call.bind(operations))
  const client = createTylinaCommandClient(standalone.call.bind(standalone))
  await expect(client.query('help', { command: 'workspace.save' })).rejects.toThrow('Unavailable')
  const save = vi.fn(async (): Promise<Record<string, unknown>> => ({ saved: true }))
  const connected = new ToolRegistry()
  registerWorkspaceSaveCommand(
    connected,
    createWorkspaceFileCommandHandler({ ...files, save })
  )
  const gateway = createTylinaCommandRegistry(connected.definitions(), connected.call.bind(connected))
  expect(gateway.definitions().map(({ name }) => name)).toEqual(['tylina'])
  const signal = new AbortController().signal
  expect((await gateway.call('tylina', { command: 'workspace.save' }, { signal })).structuredContent).toEqual({ saved: true })
  expect(save).toHaveBeenCalledWith(signal)
  await expect(gateway.call('tylina', { command: 'workspace.save', args: { contents: 'Do not replay' } })).rejects.toThrow()

  save.mockResolvedValueOnce({ saved: false, persistenceError: 'x'.repeat(10_000) })
  const incomplete = await gateway.call('tylina', { command: 'workspace.save' })
  expect(incomplete.isError).toBe(true)
  expect(incomplete.structuredContent).toEqual({
    saved: false,
    persistenceError: 'x'.repeat(8_192)
  })
  expect(incomplete.content[0]).toMatchObject({
    type: 'text',
    text: expect.stringMatching(/^Workspace save is incomplete:/u)
  })

  save.mockResolvedValueOnce({ saved: 'yes' } as never)
  await expect(gateway.call('tylina', { command: 'workspace.save' }))
    .rejects.toThrow('invalid workspace-save receipt')
})


test('Tylina complements native harness tools without registering legacy hash file tools', async () => {
  const operations = createTylinaToolDefinitions()
  expect(operations.map(({ name }) => name)).not.toEqual(expect.arrayContaining([
    'tylina_list_files',
    'tylina_read_file',
    'tylina_write_file',
    'tylina_edit_file',
    'tylina_delete_files'
  ]))
  const call = vi.fn()
  const registry = createTylinaCommandRegistry(operations, call)
  const result = await registry.call('tylina', { command: 'help' })
  const commands = (result.structuredContent as { commands: { command: string }[] }).commands.map((item) => item.command)
  expect(commands).toContain('editor.state')
  expect(commands).toContain('render.page')
  expect(commands).toContain('skill.read')
  expect(commands).not.toContain('file.read')
  expect(commands).not.toContain('file.edit')
  const templateHelp = await registry.call('tylina', {
    command: 'help',
    args: { command: 'template.inspect' }
  })
  expect(templateHelp.content[0]).toMatchObject({
    type: 'text',
    text: expect.stringContaining(
      'Exact template spec returned by `tylina_list_templates`.'
    )
  })
  await expect(registry.call('tylina', { command: 'file.read', args: { file: 'main.typ' } })).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
})

test('private file transactions are handlers rather than registered Agent tools', async () => {
  const command = createWorkspaceFileCommandHandler({
    read: vi.fn(),
    list: () => [],
    apply: vi.fn(async () => ({ applied: true })),
    writeText: vi.fn(async () => ({ applied: true }))
  })
  await expect(command({
    kind: 'file-command',
    operation: 'write-resource',
    args: {
      file: 'asset.png',
      contentsBase64: 'AA==',
      expectedVersion: null,
      resourceKind: 'image'
    }
  })).rejects.toThrow('unavailable')
})
