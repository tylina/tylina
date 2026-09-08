import { createWorkspacePathRelative } from './workspace-path'

/** Ordinary permission bits only; workspace data cannot request setuid/setgid bits. */
export function requireWorkspaceEntryMode(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0o777) {
    throw new Error('Invalid workspace file permissions')
  }
  return value
}

export function copyWorkspaceEntryModes(rootPath: string, modes: Readonly<Record<string, number>> = {}): Readonly<Record<string, number>> {
  const result: Record<string, number> = {}
  for (const [path, mode] of Object.entries(modes)) {
    if (!createWorkspacePathRelative({ rootPath, path })) throw new Error('Workspace file permissions escape their root')
    result[path] = requireWorkspaceEntryMode(mode)
  }
  return Object.freeze(result)
}

export function equalWorkspaceEntryModes(a: Readonly<Record<string, number>> = {}, b: Readonly<Record<string, number>> = {}): boolean {
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([path, mode]) => b[path] === mode)
}
