import {
  mkdtemp,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import {
  createConfiguredMcpServerStore
} from '../../../src/main/workspace-agent/configured-mcp-servers'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (path) => rm(path, { recursive: true, force: true })
  ))
})

describe('configured MCP server store', () => {
  test('persists direct stdio configurations and their enabled state', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'mcp-servers.json')
    const store = createConfiguredMcpServerStore({
      filePath,
      createId: () => 'mcp-local'
    })

    const created = await store.save({
      id: null,
      name: ' Local tools ',
      command: ' local-mcp ',
      args: ['--stdio', ' profile with spaces '],
      enabled: true
    })
    expect(created).toEqual({
      id: 'mcp-local',
      name: 'Local tools',
      command: 'local-mcp',
      args: ['--stdio', ' profile with spaces '],
      enabled: true
    })

    await expect(store.save({
      ...created,
      enabled: false
    })).resolves.toEqual({
      ...created,
      enabled: false
    })
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({
      version: 1,
      servers: [{
        ...created,
        enabled: false
      }]
    })
  })

  test('serializes mutations and rejects duplicate names', async () => {
    const directory = await createTemporaryDirectory()
    const store = createConfiguredMcpServerStore({
      filePath: join(directory, 'mcp-servers.json'),
      createId: (() => {
        let next = 0
        return () => `mcp-${++next}`
      })()
    })
    const [first, second] = await Promise.all([
      store.save({
        id: null,
        name: 'One',
        command: 'one-mcp',
        args: [],
        enabled: true
      }),
      store.save({
        id: null,
        name: 'Two',
        command: 'two-mcp',
        args: ['serve'],
        enabled: false
      })
    ])
    expect(await store.list()).toEqual([first, second])

    await expect(store.save({
      ...second,
      name: ' one '
    })).rejects.toThrow('name')

    await store.remove(first.id)
    await expect(store.list()).resolves.toEqual([second])
    await expect(store.remove('missing')).rejects.toThrow('no longer exists')
  })

  test('rejects shell-shaped and unbounded values', async () => {
    const directory = await createTemporaryDirectory()
    const store = createConfiguredMcpServerStore({
      filePath: join(directory, 'mcp-servers.json')
    })
    const baseline = {
      id: null,
      name: 'Tools',
      args: [] as string[],
      enabled: true
    }
    await expect(store.save({
      ...baseline,
      command: 'mcp-server --stdio'
    })).rejects.toThrow('executable')
    await expect(store.save({
      ...baseline,
      command: 'mcp-server',
      args: new Array(65).fill('--flag')
    })).rejects.toThrow('Invalid')
    await expect(store.save({
      ...baseline,
      command: 'mcp-server',
      enabled: 'yes'
    } as never)).rejects.toThrow('Invalid')
    await expect(store.save({
      ...baseline,
      name: ' tylina ',
      command: 'mcp-server'
    })).rejects.toThrow('reserved')
  })

  test('rejects persisted names that conflict with the built-in server', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'mcp-servers.json')
    await writeFile(filePath, JSON.stringify({
      version: 1,
      servers: [{
        id: 'mcp-conflict',
        name: 'Tylina',
        command: 'tools-mcp',
        args: [],
        enabled: true
      }]
    }))
    const store = createConfiguredMcpServerStore({ filePath })
    await expect(store.list()).rejects.toThrow('Invalid')
  })

  test('rejects shell-shaped commands in persisted configuration', async () => {
    const directory = await createTemporaryDirectory()
    const filePath = join(directory, 'mcp-servers.json')
    await writeFile(filePath, JSON.stringify({
      version: 1,
      servers: [{
        id: 'mcp-shell',
        name: 'Unsafe tools',
        command: 'tools-mcp --stdio',
        args: [],
        enabled: true
      }]
    }))
    const store = createConfiguredMcpServerStore({ filePath })
    await expect(store.list()).rejects.toThrow('Invalid')
  })
})

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-mcp-config-'))
  temporaryDirectories.push(directory)
  return directory
}
