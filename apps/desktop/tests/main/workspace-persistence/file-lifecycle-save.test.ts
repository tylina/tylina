import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { writeExternalWorkspaceChanges } from '../../../src/main/workspace-persistence/durability'

async function fixture() {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-file-lifecycle-'))
  const mainFilePath = join(rootPath, 'main.typ'), resourcePath = join(rootPath, 'artifact.txt')
  const bytes = Buffer.from([0x00, 0xff, 0x80, 0x0d, 0x0a])
  await writeFile(mainFilePath, '= Original\n')
  await writeFile(resourcePath, bytes)
  const baseline: PersistedWorkspaceRecord = { rootPath, mainFilePath, activeSourceFilePath: mainFilePath, filePaths: [mainFilePath, resourcePath],
    files: { [mainFilePath]: { path: mainFilePath, contents: '= Original\n' } },
    resources: { [resourcePath]: { path: resourcePath, kind: 'other', contentsBase64: bytes.toString('base64') } } }
  return { rootPath, mainFilePath, resourcePath, bytes, baseline,
    cleanup: () => rm(rootPath, { recursive: true, force: true }) }
}

test('saving resource Undo deletes its admitted disk bytes and Redo restores the exact bytes', async () => {
  const f = await fixture()
  try {
    const removed = { ...f.baseline, filePaths: [f.mainFilePath], resources: {} }
    expect((await writeExternalWorkspaceChanges({ workspace: removed, baseline: f.baseline })).status).toBe('saved')
    await expect(readFile(f.resourcePath)).rejects.toMatchObject({ code: 'ENOENT' })
    const saved = await writeExternalWorkspaceChanges({ workspace: f.baseline, baseline: removed })
    expect(saved.status).toBe('saved')
    if (saved.status === 'saved') expect(saved.workspace.resources[f.resourcePath]?.contentsBase64).toBe(f.bytes.toString('base64'))
    expect(await readFile(f.resourcePath)).toEqual(f.bytes)
  } finally { await f.cleanup() }
})

for (const retain of ['no-index', 'indexed', 'metadata'] as const) {
  test(`partial or unloaded snapshots retain resource bytes (${retain})`, async () => {
    const f = await fixture()
    try {
      const workspace = { ...f.baseline, resources: retain === 'metadata'
        ? { [f.resourcePath]: { path: f.resourcePath, kind: 'other' as const } } : {},
        filePaths: retain === 'no-index' ? undefined : retain === 'indexed' ? f.baseline.filePaths : [f.mainFilePath] }
      expect((await writeExternalWorkspaceChanges({ workspace, baseline: f.baseline })).status).toBe('saved')
      expect(await readFile(f.resourcePath)).toEqual(f.bytes)
    } finally { await f.cleanup() }
  })
}

for (const unknown of [false, true]) {
  test(`resource removal rejects ${unknown ? 'unknown' : 'stale'} baseline bytes before any source write`, async () => {
    const f = await fixture()
    try {
      if (unknown) delete f.baseline.resources[f.resourcePath].contentsBase64
      else await writeFile(f.resourcePath, 'Outside change')
      const workspace = { ...f.baseline, filePaths: [f.mainFilePath], resources: {},
        files: { [f.mainFilePath]: { path: f.mainFilePath, contents: '= Agent edit\n' } } }
      expect(await writeExternalWorkspaceChanges({ workspace, baseline: f.baseline })).toEqual({ status: 'conflict', paths: [f.resourcePath] })
      expect(await readFile(f.mainFilePath, 'utf8')).toBe('= Original\n')
      expect(await readFile(f.resourcePath)).toEqual(unknown ? f.bytes : Buffer.from('Outside change'))
    } finally { await f.cleanup() }
  })
}

test('text and binary replacement share the original byte baseline in both directions', async () => {
  const f = await fixture()
  try {
    const text = { ...f.baseline, resources: {}, files: { ...f.baseline.files,
      [f.resourcePath]: { path: f.resourcePath, contents: 'UTF-8 中文\r\n' } } }
    expect((await writeExternalWorkspaceChanges({ workspace: text, baseline: f.baseline })).status).toBe('saved')
    expect(await readFile(f.resourcePath, 'utf8')).toBe('UTF-8 中文\r\n')
    expect((await writeExternalWorkspaceChanges({ workspace: f.baseline, baseline: text })).status).toBe('saved')
    expect(await readFile(f.resourcePath)).toEqual(f.bytes)
  } finally { await f.cleanup() }
})
