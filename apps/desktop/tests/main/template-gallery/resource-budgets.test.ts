import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { readTemplateResponse } from '@tylina/templates/node/response'
import { scanTemplateDirectory } from '@tylina/templates/node/directory-scaffold'

test('oversized catalog/image responses cancel declared and streaming bodies', async () => {
  for (const declared of [true, false]) {
    let cancelled = false
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(10)) },
      cancel() { cancelled = true }
    }), { headers: declared ? { 'content-length': '20' } : {} })
    await expect(readTemplateResponse(response, 5)).rejects.toThrow('byte budget')
    expect(cancelled).toBe(true)
  }
})

test('template traversal stops at bounded metadata, rejects symlinks and respects cancellation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-template-budget-'))
  try {
    await mkdir(join(root, 'empty'))
    await writeFile(join(root, 'main.typ'), '= Template')
    await writeFile(join(root, 'another.typ'), 'Another file')
    await expect(scanTemplateDirectory(root, [], { maxFiles: 1 })).rejects.toThrow('inventory exceeds')
    await expect(scanTemplateDirectory(root, [], { maxEntries: 1 })).rejects.toThrow('inventory exceeds')
    await expect(scanTemplateDirectory(root, [], { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
    await symlink(join(root, 'main.typ'), join(root, 'linked.typ'))
    await expect(scanTemplateDirectory(root)).rejects.toThrow('unsupported filesystem entry')
  } finally { await rm(root, { recursive: true, force: true }) }
})
