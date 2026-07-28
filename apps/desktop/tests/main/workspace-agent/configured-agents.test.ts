import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import {
  createConfiguredAgentStore
} from '../../../src/main/workspace-agent/configured-agents'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (path) => rm(path, { recursive: true, force: true })
  ))
})

describe('configured ACP Agent store', () => {
  test('persists direct executable configurations with stable ids', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'agents.json')
    const ids = ['custom-first', 'custom-second']
    const store = createConfiguredAgentStore({
      filePath,
      createId: () => ids.shift() ?? 'custom-extra'
    })

    const created = await store.save({
      id: null,
      name: 'Local Agent',
      command: ' local-agent-acp ',
      args: ['--stdio', ' profile with spaces ']
    })
    expect(created).toEqual({
      id: 'custom-first',
      name: 'Local Agent',
      command: 'local-agent-acp',
      args: ['--stdio', ' profile with spaces ']
    })

    await expect(store.save({
      id: created.id,
      name: 'Local Agent Pro',
      command: '/opt/agents/local-agent',
      args: []
    })).resolves.toEqual({
      id: 'custom-first',
      name: 'Local Agent Pro',
      command: '/opt/agents/local-agent',
      args: []
    })

    await expect(store.list()).resolves.toEqual([{
      id: 'custom-first',
      name: 'Local Agent Pro',
      command: '/opt/agents/local-agent',
      args: []
    }])
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({
      version: 1,
      agents: [{
        id: 'custom-first',
        name: 'Local Agent Pro',
        command: '/opt/agents/local-agent',
        args: []
      }]
    })
  })

  test('serializes mutations and rejects ambiguous duplicate names', async () => {
    const directory = await createTemporaryDirectory()
    const store = createConfiguredAgentStore({
      filePath: join(directory, 'agents.json'),
      createId: (() => {
        let next = 0
        return () => `custom-${++next}`
      })()
    })

    const [first, second] = await Promise.all([
      store.save({
        id: null,
        name: 'One',
        command: 'one-acp',
        args: []
      }),
      store.save({
        id: null,
        name: 'Two',
        command: 'two-acp',
        args: ['serve']
      })
    ])
    expect(await store.list()).toEqual([first, second])

    await expect(store.save({
      id: second.id,
      name: ' one ',
      command: 'another-acp',
      args: []
    })).rejects.toThrow('name')

    await store.remove(first.id)
    await expect(store.list()).resolves.toEqual([second])
    await expect(store.remove('missing')).rejects.toThrow('no longer exists')
  })

  test('rejects shell-shaped or unbounded configuration values', async () => {
    const directory = await createTemporaryDirectory()
    const store = createConfiguredAgentStore({
      filePath: join(directory, 'agents.json')
    })

    await expect(store.save({
      id: null,
      name: 'Agent',
      command: '',
      args: []
    })).rejects.toThrow('Invalid')
    await expect(store.save({
      id: null,
      name: 'Agent',
      command: 'agent-acp\u0000--unsafe',
      args: []
    })).rejects.toThrow('Invalid')
    await expect(store.save({
      id: null,
      name: 'Agent',
      command: 'agent-acp --flag',
      args: []
    })).rejects.toThrow('executable')
    await expect(store.save({
      id: null,
      name: 'Agent',
      command: 'agent-acp',
      args: new Array(65).fill('--flag')
    })).rejects.toThrow('Invalid')
  })
})

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-agent-config-'))
  temporaryDirectories.push(directory)
  return directory
}
