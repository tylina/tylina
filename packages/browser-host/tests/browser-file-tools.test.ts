import { expect, test, vi } from 'vitest'
import { ToolRegistry } from '../../agent-tools/src/registry'
import { createWorkspaceFileCommandHandler, type WorkspaceFileTools } from '../../agent-tools/src/files'
import { sha256 } from '../../agent-tools/src/crypto'
import { registerCanonicalFileTools } from '@tylina/agent-harness/file-tools'
import type { AgentCompileAdmission } from '@tylina/agent-harness/file-tools'

function setup(initial = 'Human 👋 text', validateMutation?: (request: {
  filePath: string
  content: string | null
}, signal?: AbortSignal) => Promise<AgentCompileAdmission>) {
  const files = new Map<string, string | Uint8Array<ArrayBuffer>>([['main.typ', initial]])
  const writeText = vi.fn(async (path: string, value: string, expected: string | null) => {
    const current = files.get(path)
    if ((current === undefined ? null : await sha256(current)) !== expected) throw new Error('The file changed')
    files.set(path, value)
    return {
      applied: true,
      saved: true,
      files: [{ file: path, version: await sha256(value) }]
    }
  })
  const owner: WorkspaceFileTools = {
    async read(file) {
      const value = files.get(file)
      if (value === undefined) throw new Error('Missing file')
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
      return { file, text: typeof value === 'string' ? value : null, bytes, version: await sha256(bytes) }
    },
    list: () => Array.from(files.keys(), file => ({ file, kind: 'text' as const })),
    writeText, apply: async changes => {
      for (const change of changes) {
        const current = files.get(change.file)
        if (!current || await sha256(current) !== change.expectedVersion) throw new Error('The file changed')
      }
      for (const change of changes) files.delete(change.file)
      return { applied: true, saved: true }
    }
  }
  const command = vi.fn(createWorkspaceFileCommandHandler(owner)), registry = new ToolRegistry()
  registerCanonicalFileTools(registry, command, { validateMutation })
  return { registry, files, owner, writeText, command }
}

test('publishes conventional file tools without internal versions or legacy names', () => {
  const { registry } = setup()
  const definitions = registry.definitions()
  expect(definitions.map(({ name }) => name)).toEqual([
    'read',
    'edit',
    'write',
    'remove',
    'list'
  ])
  expect(definitions.find(({ name }) => name === 'write')?.description).toContain(
    'Pass the complete replacement directly in this call'
  )
  expect(JSON.stringify(definitions)).not.toMatch(
    /sha256|expectedVersion|tylina_(?:read|write|edit|delete|list)_/iu
  )
})

test('browser read uses conventional one-based line windows while keeping the canonical version internal', async () => {
  const { registry, files, writeText } = setup()
  const read = await registry.call('read', { file_path: 'main.typ' })
  expect(read.content).toEqual([{ type: 'text', text: [
    '<path>main.typ</path>',
    '<type>file</type>',
    '<content>',
    '1: Human 👋 text',
    '(End of file - total 1 lines)',
    '</content>'
  ].join('\n') }])
  expect(read.structuredContent).toEqual({
    path: 'main.typ',
    offset: 1,
    lines: [{ number: 1, text: 'Human 👋 text' }],
    totalLines: 1
  })
  expect(read.structuredContent).not.toHaveProperty('sha256')
  const edited = await registry.call('edit', {
    file_path: 'main.typ', old_string: '👋', new_string: '你好'
  })
  expect(edited.structuredContent).toEqual({
    path: 'main.typ', applied: true, saved: true
  })
  expect(files.get('main.typ')).toBe('Human 你好 text')
  expect(writeText).toHaveBeenCalledTimes(1)
})

test('browser read returns bounded binary metadata for document import', async () => {
  const { registry, files } = setup()
  const bytes = new Uint8Array([1, 2, 3])
  files.set('source.pdf', bytes)

  const read = await registry.call('read', { file_path: 'source.pdf' })

  expect(read.structuredContent).toEqual({
    path: 'source.pdf',
    bytes: 3
  })
  expect(read.content).toEqual([{
    type: 'text',
    text: '<path>source.pdf</path>\n<type>binary</type>\n<size>3 bytes</size>'
  }])
})

test('browser read paginates logical lines and rejects an out-of-range line', async () => {
  const { registry } = setup('first\r\nsecond\nthird\nfourth\n')

  const read = await registry.call('read', {
    file_path: 'main.typ',
    offset: 2,
    limit: 2
  })

  expect(read.structuredContent).toEqual({
    path: 'main.typ',
    offset: 2,
    lines: [
      { number: 2, text: 'second' },
      { number: 3, text: 'third' }
    ],
    totalLines: 4
  })
  expect(read.content[0]).toEqual({
    type: 'text',
    text: [
      '<path>main.typ</path>',
      '<type>file</type>',
      '<content>',
      '2: second',
      '3: third',
      '(Showing lines 2-3 of 4. Use offset=4 to continue.)',
      '</content>'
    ].join('\n')
  })
  await expect(registry.call('read', {
    file_path: 'main.typ',
    offset: 5
  })).rejects.toThrow('only 4 lines')
})

test('does not let the text writer replace a binary file after inspection', async () => {
  const { registry, files, writeText } = setup()
  files.set('source.pdf', new Uint8Array([1, 2, 3]))
  await registry.call('read', { file_path: 'source.pdf' })

  await expect(registry.call('write', {
    file_path: 'source.pdf',
    content: 'not a PDF'
  })).rejects.toThrow('UTF-8 text only')
  expect(writeText).not.toHaveBeenCalled()
  expect(files.get('source.pdf')).toEqual(new Uint8Array([1, 2, 3]))
})

test.each(['missing', 'repeated'])('rejects %s text matches without writing', async kind => {
  const { registry, writeText } = setup('same same')
  await expect(registry.call('edit', {
    file_path: 'main.typ',
    old_string: kind === 'missing' ? 'absent' : 'same',
    new_string: 'new'
  })).rejects.toThrow()
  expect(writeText).not.toHaveBeenCalled()
})

test('replace_all uses the conventional literal-edit contract', async () => {
  const { registry, files } = setup('same same')
  await registry.call('edit', {
    file_path: 'main.typ',
    old_string: 'same',
    new_string: 'new',
    replace_all: true
  })
  expect(files.get('main.typ')).toBe('new new')
  await expect(registry.call('edit', {
    file_path: 'main.typ', old_string: 'new', new_string: 'new'
  })).rejects.toThrow(/must differ/i)
})

test('retains concurrency protection inside exact edits', async () => {
  const { registry, files, owner, writeText } = setup()
  const read = owner.read.bind(owner)
  owner.read = async (...args) => {
    const snapshot = await read(...args)
    files.set('main.typ', 'New human input')
    return snapshot
  }
  await expect(registry.call('edit', {
    file_path: 'main.typ', old_string: 'text', new_string: 'change'
  })).rejects.toThrow('changed')
  expect(files.get('main.typ')).toBe('New human input')
  expect(writeText).not.toHaveBeenCalled()
})

test('preflights candidate source and requires an explicit intermediate-error opt-in', async () => {
  const validateMutation = vi.fn(async ({ content }: { content: string | null }) => {
    if (content?.includes('broken')) throw new Error('candidate does not compile')
    return { compileCheck: 'passed' as const, expectedSourceRevision: 8 }
  })
  const { registry, files, writeText } = setup('= Valid\n', validateMutation)

  await expect(registry.call('edit', {
    file_path: 'main.typ',
    old_string: 'Valid',
    new_string: 'broken'
  })).rejects.toThrow('does not compile')
  expect(files.get('main.typ')).toBe('= Valid\n')
  expect(writeText).not.toHaveBeenCalled()
  expect(validateMutation).toHaveBeenCalledWith({
    filePath: 'main.typ',
    content: '= broken\n'
  }, undefined)

  const skipped = await registry.call('edit', {
    file_path: 'main.typ',
    old_string: 'Valid',
    new_string: 'broken',
    allow_compile_errors: true
  })
  expect(files.get('main.typ')).toBe('= broken\n')
  expect(validateMutation).toHaveBeenCalledTimes(1)
  expect(skipped.structuredContent).toMatchObject({
    compileCheck: 'skipped-explicitly'
  })
  expect(skipped.content[0]).toMatchObject({
    text: expect.stringContaining('preflight was explicitly skipped')
  })
})

test('carries a passed preflight revision to the internal canonical mutation only', async () => {
  const validateMutation = vi.fn(async () => ({
    compileCheck: 'passed' as const,
    expectedSourceRevision: 12
  }))
  const { registry, command } = setup('= Valid\n', validateMutation)

  await registry.call('edit', {
    file_path: 'main.typ',
    old_string: 'Valid',
    new_string: 'Updated'
  })

  expect(command).toHaveBeenNthCalledWith(1, {
    kind: 'file-command',
    operation: 'read',
    args: { file: 'main.typ', limit: 384 * 1024 }
  }, undefined)
  expect(command).toHaveBeenNthCalledWith(2, {
    kind: 'file-command',
    operation: 'edit',
    expectedSourceRevision: 12,
    args: {
      file: 'main.typ',
      expectedVersion: expect.any(String),
      edits: [{ start: 2, end: 7, text: 'Updated' }]
    }
  }, undefined)

  await registry.call('write', {
    file_path: 'created.typ',
    content: '= Created'
  })
  expect(command).toHaveBeenNthCalledWith(3, {
    kind: 'file-command',
    operation: 'write',
    expectedSourceRevision: 12,
    args: {
      file: 'created.typ',
      contents: '= Created',
      expectedVersion: null
    }
  }, undefined)
})

test('write remembers its own result but does not overwrite unread or externally changed files', async () => {
  const { registry, files } = setup()
  await registry.call('write', { file_path: 'new.typ', content: 'Created' })
  await registry.call('write', { file_path: 'new.typ', content: 'Updated' })
  expect(files.get('new.typ')).toBe('Updated')
  await expect(registry.call('write', { file_path: 'main.typ', content: 'Overwrite' })).rejects.toThrow('changed')
  await registry.call('read', { file_path: 'main.typ' })
  files.set('main.typ', 'Human edits after read')
  await expect(registry.call('write', { file_path: 'main.typ', content: 'Overwrite' })).rejects.toThrow('changed')
  expect(files.get('main.typ')).toBe('Human edits after read')
})

test('marks an applied edit with save failure explicitly without retrying', async () => {
  const { registry, writeText } = setup()
  writeText.mockResolvedValueOnce({
    applied: true,
    saved: false,
    files: [{ file: 'main.typ', version: 'unused' }]
  })
  const result = await registry.call('edit', {
    file_path: 'main.typ', old_string: 'text', new_string: 'change'
  })
  expect(result.structuredContent).toEqual({
    path: 'main.typ', applied: true, saved: false
  })
  expect(result.content).toEqual([{ type: 'text', text: 'Edited main.typ; saving is incomplete. Do not repeat the edit.' }])
  expect(writeText).toHaveBeenCalledTimes(1)
})

test('lists subsequent metadata pages for local directory owners', async () => {
  const { registry, files } = setup()
  for (let i = 0; i < 129; i++) files.set(`${i}.typ`, '')
  const first = await registry.call('list', {})
  expect(first.structuredContent).toMatchObject({ nextOffset: 128 })
  expect(first.content[0]).toMatchObject({
    type: 'text',
    text: expect.stringContaining('Directory .: 128 entries.')
  })
  expect(first.content[0]).toMatchObject({
    text: expect.stringContaining('More entries: continue with offset 128.')
  })
  expect(first.content[0]).not.toMatchObject({ text: expect.stringContaining('"files"') })
  const next = await registry.call('list', { offset: 128 })
  expect(next.structuredContent).toMatchObject({ total: 130, nextOffset: null })
})

test('bounds directory output before the owner chooses its continuation', async () => {
  const { registry, files } = setup()
  for (let i = 0; i < 20; i++) files.set(`${String(i).padStart(2, '0')}-${'x'.repeat(8_000)}.typ`, '')
  const result = await registry.call('list', { limit: 20 })
  const output = result.content.find((part) => part.type === 'text')?.text ?? ''
  expect(output.length).toBeLessThan(50 * 1024)
  expect(result.structuredContent).toMatchObject({ nextOffset: 7 })
  expect(output).toContain('More entries: continue with offset 7.')
})

test('remove uses the host-observed version and preserves later human edits', async () => {
  const { registry, files } = setup()
  await expect(registry.call('remove', { file_path: 'main.typ' })).rejects.toThrow('Read the file')
  await registry.call('read', { file_path: 'main.typ' })
  files.set('main.typ', 'Later human text')
  await expect(registry.call('remove', { file_path: 'main.typ' })).rejects.toThrow('changed')
  expect(files.get('main.typ')).toBe('Later human text')
  await registry.call('read', { file_path: 'main.typ' })
  const removed = await registry.call('remove', { file_path: 'main.typ' })
  expect(removed.structuredContent).toEqual({
    path: 'main.typ', applied: true, saved: true
  })
  expect(removed.content).toEqual([
    { type: 'text', text: 'Removed main.typ.' }
  ])
  expect(files.has('main.typ')).toBe(false)
})
