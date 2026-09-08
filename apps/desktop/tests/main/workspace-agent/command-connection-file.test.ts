import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { parseTylinaConnectionConfig, readTylinaConnectionFile } from '../../../../../integrations/npm-sdk/connection-file'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })
const config = (server: unknown) => ({ mcpServers: { tylina: server, unrelated: { command: 'must-not-run' } } })

describe('explicit Tylina MCP connection files', () => {
  test('reads the copied DSH HTTP connection without selecting another MCP server', () => {
    expect(parseTylinaConnectionConfig(config({ type: 'http', url: 'http://127.0.0.1:3000/tylina/mcp/owned',
      headers: { Authorization: 'Bearer test-credential' } }), '/settings/mcp.json')).toEqual({
      url: 'http://127.0.0.1:3000/tylina/mcp/owned', headers: { Authorization: 'Bearer test-credential' } })
    expect(() => parseTylinaConnectionConfig({ mcpServers: { other: { command: 'node' } } }, '/settings/mcp.json')).toThrow('mcpServers.tylina')
  })

  test('preserves stdio arguments and literal environment values; resolves cwd against the chosen file', () => {
    expect(parseTylinaConnectionConfig(config({ command: 'node', args: ['entry with spaces.js', '$(not-a-shell)'],
      cwd: '../project', env: { TYLINA_TEST_VALUE: '${NOT_INTERPOLATED}' } }), join(tmpdir(), 'settings', 'mcp.json')))
      .toEqual({ command: 'node', args: ['entry with spaces.js', '$(not-a-shell)'], cwd: join(tmpdir(), 'project'),
        env: { TYLINA_TEST_VALUE: '${NOT_INTERPOLATED}' } })
  })

  test.each([
    { command: 'node', url: 'https://example.com/mcp' },
    { command: 'node', args: 'entry.js' },
    { command: 'node', env: { SECRET: 42 } },
    { command: 'node', disabled: true },
    { command: 'node', enabled: false },
    { type: 'sse', url: 'https://example.com/sse' },
    { command: 'node', env_vars: ['TYLINA_MISSING_TEST_ENV_08FECC'] }
  ])('rejects unusable or ambiguous connection settings %#', (server) => {
    expect(() => parseTylinaConnectionConfig(config(server), '/settings/mcp.json')).toThrow()
  })

  test('reads one explicit bounded file and supports cancellation without revealing its contents', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tylina-connection-')); roots.push(root)
    const path = join(root, 'mcp.json')
    await writeFile(path, JSON.stringify(config({ command: 'node', args: ['server.js'] })), { mode: 0o600 })
    expect(await readTylinaConnectionFile(path)).toMatchObject({ command: 'node', args: ['server.js'] })
    const abort = new AbortController(); abort.abort(new Error('cancelled before reading'))
    await expect(readTylinaConnectionFile(path, abort.signal)).rejects.toThrow('cancelled before reading')
    await writeFile(path, '{ private-credential-invalid-json')
    await expect(readTylinaConnectionFile(path)).rejects.toThrow('contains invalid JSON')
    await writeFile(path, 'x'.repeat(512 * 1024 + 1))
    await expect(readTylinaConnectionFile(path)).rejects.toThrow('at most 512 KiB')
  })
})
