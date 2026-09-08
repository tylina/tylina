import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createExternalAgentConnections } from '../../../src/main/workspace-agent/external-connection'

const directories: string[] = []
afterEach(async () => { for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true }) })
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'tylina-external-connection-'))
  directories.push(root)
  let token = 0
  const revoke = vi.fn()
  const choose = vi.fn<Parameters<typeof createExternalAgentConnections>[0]['choose']>(async () => 'export')
  const destination = vi.fn(async () => join(root, 'connection.json'))
  const request = vi.fn(async () => ({ kind: 'get-current-main-file' as const, mainFile: 'main.typ' }))
  const launch = vi.fn(async () => ({ name: 'Tylina', command: '/electron', args: ['/mcp.js'],
    env: [{ name: 'TYLINA_MCP_CONTROL_TOKEN', value: `test-grant-${++token}` }] }))
  const manager = createExternalAgentConnections({ draftsDirPath: join(root, 'drafts'),
    rendererControl: { request, dispose() {} }, launch, revoke, choose, destination })
  return { root, manager, launch, revoke, choose, destination, request,
    input: { workspaceRootPath: root, locale: 'en' as const } }
}

test('exports a private standard configuration without creating an AI session; revocation is explicit', async () => {
  const f = await fixture()
  await f.manager.manage(f.input)
  const config = JSON.parse(await readFile(await f.destination(), 'utf8'))
  expect(Object.keys(config.mcpServers)).toEqual(['tylina'])
  expect(config.mcpServers.tylina).toMatchObject({ type: 'stdio', command: '/electron', args: ['/mcp.js'] })
  if (process.platform !== 'win32') expect((await stat(await f.destination())).mode & 0o777).toBe(0o600)
  expect(f.request).toHaveBeenCalledWith(expect.objectContaining({ workspaceIdentityPath: f.root }))
  f.choose.mockResolvedValue('revoke')
  await f.manager.manage(f.input)
  expect(f.choose).toHaveBeenLastCalledWith(f.input, true)
  expect(f.revoke).toHaveBeenCalledWith('test-grant-1')
  await f.manager.manage(f.input)
  expect(f.choose).toHaveBeenLastCalledWith(f.input, false)
})

test('cancel creates no grant; existing files survive and only the failed provisional grant is revoked', async () => {
  const f = await fixture()
  f.choose.mockResolvedValueOnce('cancel')
  await f.manager.manage(f.input)
  expect(f.launch).not.toHaveBeenCalled()
  await f.manager.manage(f.input)
  const original = await readFile(await f.destination(), 'utf8')
  await expect(f.manager.manage(f.input)).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await readFile(await f.destination(), 'utf8')).toBe(original)
  expect(f.revoke.mock.calls).toEqual([['test-grant-2']])
  f.manager.dispose()
  expect(f.revoke.mock.calls).toEqual([['test-grant-2'], ['test-grant-1']])
})

test('re-export replaces the previous grant only after the new configuration is written', async () => {
  const f = await fixture()
  await f.manager.manage(f.input)
  f.destination.mockResolvedValue(join(f.root, 'second.json'))
  await f.manager.manage(f.input)
  expect(f.revoke.mock.calls).toEqual([['test-grant-1']])
  f.manager.dispose()
  expect(f.revoke.mock.calls).toEqual([['test-grant-1'], ['test-grant-2']])
})

test('rejects missing or stale workspaces without silently opening the home directory', async () => {
  const f = await fixture()
  await expect(f.manager.manage({ ...f.input, workspaceRootPath: join(f.root, 'missing') })).rejects.toThrow()
  expect(f.launch).not.toHaveBeenCalled()
  f.request.mockRejectedValueOnce(new Error('Workspace changed'))
  await expect(f.manager.manage(f.input)).rejects.toThrow('Workspace changed')
  expect(f.launch).not.toHaveBeenCalled()
  await writeFile(join(f.root, 'file.typ'), 'Hello')
  await expect(f.manager.manage({ ...f.input, workspaceRootPath: join(f.root, 'file.typ') })).rejects.toThrow('unavailable')
})

test('closing the window while a grant is being prepared revokes it without writing credentials', async () => {
  const f = await fixture()
  const create = f.launch.getMockImplementation()!
  f.launch.mockImplementationOnce(async () => {
    f.manager.dispose()
    return create()
  })
  await f.manager.manage(f.input)
  expect(f.revoke).toHaveBeenCalledWith('test-grant-1')
  await expect(stat(await f.destination())).rejects.toMatchObject({ code: 'ENOENT' })
})
