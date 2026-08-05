import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import {
  createApplicationUpdatePreferenceStore
} from '../../../src/main/application-update/preferences'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (path) => rm(path, { recursive: true, force: true })
  ))
})

describe('application update preferences', () => {
  test('persists the exact skipped version with serialized mutations', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'updates.json')
    const store = createApplicationUpdatePreferenceStore({ filePath })

    expect(await store.read()).toEqual({ skippedVersion: null })
    await Promise.all([store.skip('0.3.0'), store.skip('0.4.0')])
    expect(await store.read()).toEqual({ skippedVersion: '0.4.0' })
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({
      version: 1,
      skippedVersion: '0.4.0'
    })
  })

  test('treats corrupt state as no skip and rejects unbounded values', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'updates.json')
    await writeFile(filePath, '{not json', 'utf8')
    const store = createApplicationUpdatePreferenceStore({ filePath })

    await expect(store.read()).resolves.toEqual({ skippedVersion: null })
    await expect(store.skip('x'.repeat(65))).rejects.toThrow('Invalid')
  })
})

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-update-prefs-'))
  temporaryDirectories.push(directory)
  return directory
}
