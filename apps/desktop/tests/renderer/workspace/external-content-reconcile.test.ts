import { expect, test } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { reconcileWorkspaceFolderSnapshot } from '../../../../../packages/editor/src/workspace/persistence-model'

const root = '/project', main = `${root}/main.typ`, data = `${root}/data.txt`
function record(): PersistedWorkspaceRecord { return { rootPath: root, mainFilePath: main, activeSourceFilePath: main,
  files: { [main]: { path: main, contents: 'Writing' } }, resources: {}, filePaths: [main, data] } }

test('an external text-to-binary replacement cannot leave two canonical entries at one path', () => {
  const previousDisk = record(); previousDisk.files[data] = { path: data, contents: 'Previous data' }
  const current = structuredClone(previousDisk), nextDisk = record()
  nextDisk.resources[data] = { path: data, kind: 'other', contentsBase64: 'AAE=' }
  const result = reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk })
  expect(result.files[data]).toBeUndefined()
  expect(result.resources[data]).toEqual(nextDisk.resources[data])
})

test('concurrent additions and resource edits retain the local bytes for conflict resolution', () => {
  const previousDisk = record(); previousDisk.filePaths = [main]
  const current = record(), nextDisk = record()
  current.files[data] = { path: data, contents: 'Locally added text' }
  nextDisk.files[data] = { path: data, contents: 'Remotely added text' }
  expect(reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk }).files[data].contents).toBe('Locally added text')
  previousDisk.resources[data] = { path: data, kind: 'other', contentsBase64: 'AAE=' }; previousDisk.filePaths.push(data)
  delete current.files[data]; current.resources[data] = { path: data, kind: 'other', contentsBase64: 'AAI=' }
  const result = reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk })
  expect(result.files[data]).toBeUndefined()
  expect(result.resources[data].contentsBase64).toBe('AAI=')
})

test('local resource removal survives an unrelated refresh while unloaded text remains materialized', () => {
  const previousDisk = record(); previousDisk.resources[data] = { path: data, kind: 'other', contentsBase64: 'AAE=' }
  const current = record(); current.filePaths = [main]
  const result = reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk: previousDisk })
  expect(result.resources[data]).toBeUndefined(); expect(result.filePaths).not.toContain(data)
  const unloaded = record(); unloaded.files = {}; unloaded.filePaths = [main]
  expect(reconcileWorkspaceFolderSnapshot({ current, previousDisk: current, nextDisk: unloaded }).files[main]).toEqual(current.files[main])
})
