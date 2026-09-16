import { describe, expect, test } from 'vitest'

import { createMemoryManagedSkillStorage } from '../src/agent/managed-skill-storage'

describe('memory managed Skill storage', () => {
  test('rejects access after its host disposes it', async () => {
    const storage = createMemoryManagedSkillStorage()

    storage.dispose()

    await expect(storage.list('/workspace/paper')).rejects.toThrow('closed')
    await expect(storage.get({
      scope: 'user',
      id: 'citation-helper',
      workspaceRootPath: null
    })).rejects.toThrow('closed')
  })
})
