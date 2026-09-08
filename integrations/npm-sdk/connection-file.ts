import { open } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { TylinaCommandConnectionOptions } from './entries/commands'

const limit = 512 * 1024
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((part) => typeof part === 'string' && !part.includes('\0'))
function stringMap(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return undefined
  if (!record(value) || !Object.values(value).every((part) => typeof part === 'string' && !part.includes('\0'))) {
    throw new Error('MCP headers and environment values must be strings')
  }
  return { ...value } as Record<string, string>
}

/** Standard JSON mcpServers configuration, explicitly selected by the caller. Values are never interpolated. */
export function parseTylinaConnectionConfig(value: unknown, configPath: string): TylinaCommandConnectionOptions {
  if (!record(value) || !record(value.mcpServers) || !record(value.mcpServers.tylina)) {
    throw new Error('The connection file must contain mcpServers.tylina')
  }
  const server = value.mcpServers.tylina
  if (server.disabled === true || server.enabled === false) throw new Error('The configured Tylina connection is disabled')
  if (server.url !== undefined && server.command !== undefined) throw new Error('Choose an HTTP endpoint or a stdio command')
  if (server.url !== undefined) {
    if (typeof server.url !== 'string' || (server.type !== undefined && server.type !== 'http')) throw new Error('Use a streamable HTTP MCP connection')
    return { url: server.url, headers: stringMap(server.headers) }
  }
  if (typeof server.command !== 'string' || !server.command.trim() || server.command.includes('\0') ||
    (server.type !== undefined && server.type !== 'stdio')) throw new Error('Use an explicit MCP stdio executable')
  if (server.args !== undefined && !strings(server.args)) throw new Error('MCP executable arguments must be strings')
  if (server.cwd !== undefined && (typeof server.cwd !== 'string' || !server.cwd || server.cwd.includes('\0'))) throw new Error('Invalid MCP working directory')
  const env = stringMap(server.env) ?? {}
  if (server.env_vars !== undefined) {
    if (!strings(server.env_vars)) throw new Error('MCP env_vars must list environment variable names')
    for (const name of server.env_vars) {
      if (!name || name.includes('=') || process.env[name] === undefined) throw new Error('An explicitly requested MCP environment variable is unavailable')
      if (!(name in env)) env[name] = process.env[name]!
    }
  }
  return { command: server.command, args: server.args as string[] | undefined, env,
    cwd: server.cwd === undefined ? undefined : resolve(dirname(resolve(configPath)), server.cwd as string) }
}

export async function readTylinaConnectionFile(path: string, signal?: AbortSignal): Promise<TylinaCommandConnectionOptions> {
  signal?.throwIfAborted()
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > limit) throw new Error('The connection must be a regular JSON file at most 512 KiB')
    const buffer = Buffer.alloc(limit + 1)
    let offset = 0
    while (offset < buffer.length) {
      signal?.throwIfAborted()
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, null)
      if (!bytesRead) break
      offset += bytesRead
    }
    signal?.throwIfAborted()
    if (offset > limit) throw new Error('The MCP connection file exceeds 512 KiB')
    let value: unknown
    try { value = JSON.parse(buffer.subarray(0, offset).toString('utf8')) }
    catch { throw new Error('The MCP connection file contains invalid JSON') }
    return parseTylinaConnectionConfig(value, path)
  } finally { await file.close() }
}
