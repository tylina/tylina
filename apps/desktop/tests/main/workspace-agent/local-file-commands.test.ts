import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'

test('standalone file transactions preserve untouched content, reject stale batches and scope every path', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-local-files-')))
  const files = createNodeWorkspaceFileCommands(root)
  const text = (value: string) => new TextEncoder().encode(value)
  try {
    await mkdir(join(root, '.git'))
    await writeFile(join(root, '.git/config'), 'private metadata')
    await symlink('.git', join(root, 'link'))
    await files.writeText('chapters/main.typ', '= Original\r\n中文 😀', null)
    const main = await files.read('chapters/main.typ')
    expect(main.text).toBe('= Original\r\n中文 😀')
    expect(await files.list()).toEqual([{ file: 'chapters', kind: 'directory' }])
    await expect(files.read('.git/config')).rejects.toThrow('metadata')
    await expect(files.read('link/config')).rejects.toThrow('Unsupported')
    await expect(files.writeText('../outside.typ', 'bad', null)).rejects.toThrow('canonical')
    const cancelled = new AbortController(); cancelled.abort()
    await expect(files.writeText('cancelled.typ', 'bad', null, cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(files.apply([
      { file: 'new.typ', expectedVersion: null, bytes: text('must not be written') },
      { file: 'chapters/main.typ', expectedVersion: '0'.repeat(64), bytes: text('stale') }
    ])).rejects.toThrow('changed')
    await expect(readFile(join(root, 'new.typ'))).rejects.toMatchObject({ code: 'ENOENT' })
    const results = await Promise.allSettled([
      files.writeText('chapters/main.typ', '= First', main.version),
      files.writeText('chapters/main.typ', '= Second', main.version)
    ])
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
    expect(await readFile(join(root, 'chapters/main.typ'), 'utf8')).toBe('= First')
    const current = await files.read('chapters/main.typ')
    await files.apply([{
      file: 'chapters/main.typ',
      expectedVersion: current.version,
      bytes: text('= Agent revision')
    }], new AbortController().signal, 7)
    expect(await readFile(join(root, 'chapters/main.typ'), 'utf8')).toBe('= Agent revision')
    await files.writeImport({
      file: 'notes/import.md',
      contents: '![Evidence](../assets/evidence.png)\n',
      expectedVersion: null,
      resources: [{
        file: 'assets/evidence.png',
        bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
        resourceKind: 'image'
      }]
    })
    expect(await readFile(join(root, 'notes/import.md'), 'utf8'))
      .toBe('![Evidence](../assets/evidence.png)\n')
    expect(await readFile(join(root, 'assets/evidence.png')))
      .toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    expect(await readFile(join(root, '.git/config'), 'utf8')).toBe('private metadata')
  } finally { await files.close(); await rm(root, { recursive: true, force: true }) }
  await expect(files.list()).rejects.toThrow('closed')
})
