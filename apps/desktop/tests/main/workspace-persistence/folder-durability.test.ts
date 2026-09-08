import { normalizeWorkspaceRecord } from '../../../src/main/workspace-persistence/normalization'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test } from 'vitest'
import { writeExternalWorkspaceChanges } from '../../../src/main/workspace-persistence/durability'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
async function setup() {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-directory-save-')); roots.push(rootPath)
  const main = join(rootPath, 'main.typ'), folder = join(rootPath, 'empty')
  await writeFile(main, '= Before'); await mkdir(folder)
  const baseline: PersistedWorkspaceRecord = { rootPath, mainFilePath: main, activeSourceFilePath: main,
    files: { [main]: { path: main, contents: '= Before' } }, resources: {}, folders: [folder], filePaths: [main] }
  return { rootPath, main, folder, baseline }
}

test('empty directories are removed and restored by the normal saved workspace transaction', async () => {
  const { rootPath, folder, baseline } = await setup()
  const request = normalizeWorkspaceRecord({ ...baseline, folders: [] })!
  expect(request.folders).toEqual([])
  const removed = await writeExternalWorkspaceChanges({ workspace: request, baseline })
  expect(removed.status).toBe('saved')
  expect(await readdir(rootPath)).toEqual(['main.typ'])
  if (removed.status !== 'saved') throw new Error('Missing save receipt')
  const restored = await writeExternalWorkspaceChanges({ workspace: baseline, baseline: removed.workspace })
  expect(restored.status).toBe('saved')
  expect(await readdir(folder)).toEqual([])
})

test('an unexpected child prevents directory removal and rolls back earlier source publication', async () => {
  const { main, folder, baseline } = await setup()
  await writeFile(join(folder, 'external.txt'), 'Keep my data')
  await expect(writeExternalWorkspaceChanges({ baseline, workspace: { ...baseline, folders: [],
    files: { [main]: { path: main, contents: '= After' } } } })).rejects.toThrow()
  expect(await readFile(main, 'utf8')).toBe('= Before')
  expect(await readFile(join(folder, 'external.txt'), 'utf8')).toBe('Keep my data')
})
