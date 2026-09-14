import { expect, test, vi } from 'vitest'
import { ToolRegistry } from '../../agent-tools/src/registry'
import { createWorkspaceFileToolRegistry, type WorkspaceFileTools } from '../../agent-tools/src/files'
import { sha256 } from '../../agent-tools/src/crypto'
import { registerBrowserFileTools } from '../src/agent/file-tools'

function setup(initial = 'Human 👋 text') {
  const files = new Map<string, string | Uint8Array<ArrayBuffer>>([['main.typ', initial]])
  const writeText = vi.fn(async (path: string, value: string, expected: string | null) => {
    const current = files.get(path)
    if ((current === undefined ? null : await sha256(current)) !== expected) throw new Error('The file changed')
    files.set(path, value)
    return { applied: true, saved: true, sha256: await sha256(value) }
  })
  const owner: WorkspaceFileTools = {
    async read(file) {
      const value = files.get(file)
      if (value === undefined) throw new Error('Missing file')
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
      return { file, text: typeof value === 'string' ? value : null, bytes, sha256: await sha256(bytes) }
    },
    list: () => Array.from(files.keys(), file => ({ file, kind: 'text' as const })),
    writeText, apply: async changes => {
      for (const change of changes) {
        const current = files.get(change.file)
        if (!current || await sha256(current) !== change.expectedSha256) throw new Error('The file changed')
      }
      for (const change of changes) files.delete(change.file)
      return { applied: true, saved: true }
    }
  }
  const internal = createWorkspaceFileToolRegistry(owner), registry = new ToolRegistry()
  registerBrowserFileTools(registry, internal.call.bind(internal), async ({ path }) => ({
    available: true, path, content: '# Focused reference', mediaType: 'text/markdown', bytes: 19, sha256: 'fixture'
  }))
  return { registry, files, owner, writeText }
}

test('browser read exposes the canonical hash while edit needs no model-supplied hash or offsets', async () => {
  const { registry, files, writeText } = setup()
  const read = await registry.call('read', { path: 'main.typ' })
  expect(read.content).toEqual([{ type: 'text', text: 'main.typ\nHuman 👋 text' }])
  expect(read.structuredContent).toMatchObject({
    path: 'main.typ',
    sha256: await sha256('Human 👋 text'),
    bytes: 15,
    text: 'Human 👋 text'
  })
  await registry.call('edit', { path: 'main.typ', oldText: '👋', newText: '你好' })
  expect(files.get('main.typ')).toBe('Human 你好 text')
  expect(writeText).toHaveBeenCalledTimes(1)
})

test('browser read returns bounded binary metadata for document import', async () => {
  const { registry, files } = setup()
  const bytes = new Uint8Array([1, 2, 3])
  files.set('source.pdf', bytes)

  const read = await registry.call('read', { path: 'source.pdf' })

  expect(read.structuredContent).toEqual({
    path: 'source.pdf',
    text: null,
    bytes: 3,
    sha256: await sha256(bytes),
    truncated: false
  })
  expect(read.content).toEqual([{
    type: 'text',
    text: `source.pdf\n[Binary file: 3 bytes; SHA-256 ${await sha256(bytes)}]`
  }])
})

test.each(['missing', 'repeated'])('rejects %s text matches without writing', async kind => {
  const { registry, writeText } = setup('same same')
  await expect(registry.call('edit', { path: 'main.typ', oldText: kind === 'missing' ? 'absent' : 'same', newText: 'new' })).rejects.toThrow()
  expect(writeText).not.toHaveBeenCalled()
})

test('retains concurrency protection inside exact edits', async () => {
  const { registry, files, owner, writeText } = setup()
  const read = owner.read.bind(owner)
  owner.read = async (...args) => {
    const snapshot = await read(...args)
    files.set('main.typ', 'New human input')
    return snapshot
  }
  await expect(registry.call('edit', { path: 'main.typ', oldText: 'text', newText: 'change' })).rejects.toThrow('changed')
  expect(files.get('main.typ')).toBe('New human input')
  expect(writeText).not.toHaveBeenCalled()
})

test('write permits creation but does not overwrite unread or changed files', async () => {
  const { registry, files } = setup()
  await registry.call('write', { path: 'new.typ', content: 'Created' })
  await expect(registry.call('write', { path: 'main.typ', content: 'Overwrite' })).rejects.toThrow('changed')
  await registry.call('read', { path: 'main.typ' })
  files.set('main.typ', 'Human edits after read')
  await expect(registry.call('write', { path: 'main.typ', content: 'Overwrite' })).rejects.toThrow('changed')
  expect(files.get('main.typ')).toBe('Human edits after read')
})

test('marks an applied edit with save failure explicitly without retrying', async () => {
  const { registry, writeText } = setup()
  writeText.mockResolvedValueOnce({ applied: true, saved: false, sha256: 'unused' })
  const result = await registry.call('edit', { path: 'main.typ', oldText: 'text', newText: 'change' })
  expect(result.content).toEqual([{ type: 'text', text: 'Edited main.typ; saving is incomplete. Do not repeat the edit.' }])
  expect(writeText).toHaveBeenCalledTimes(1)
})

test('reads bundled resources without treating their paths as workspace files', async () => {
  const { registry } = setup()
  const result = await registry.call('read', { path: 'typst-diagrams/SKILL.md', source: 'skills' })
  expect(result.content).toEqual([{ type: 'text', text: 'typst-diagrams/SKILL.md\n# Focused reference' }])
})

test('lists subsequent metadata pages for local directory owners', async () => {
  const { registry, files } = setup()
  for (let i = 0; i < 129; i++) files.set(`${i}.typ`, '')
  const first = await registry.call('list', {})
  expect(first.structuredContent).toMatchObject({ nextOffset: 128 })
  const next = await registry.call('list', { offset: 128 })
  expect(next.structuredContent).toMatchObject({ total: 130, nextOffset: null })
})

test('remove uses the host-observed version and preserves later human edits', async () => {
  const { registry, files } = setup()
  await expect(registry.call('remove', { path: 'main.typ' })).rejects.toThrow('Read the file')
  await registry.call('read', { path: 'main.typ' })
  files.set('main.typ', 'Later human text')
  await expect(registry.call('remove', { path: 'main.typ' })).rejects.toThrow('changed')
  expect(files.get('main.typ')).toBe('Later human text')
  await registry.call('read', { path: 'main.typ' })
  expect((await registry.call('remove', { path: 'main.typ' })).content).toEqual([
    { type: 'text', text: 'Removed main.typ.' }
  ])
  expect(files.has('main.typ')).toBe(false)
})
