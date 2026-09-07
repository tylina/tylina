import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
export interface RepositoryLimits { files: number; fileBytes: number; totalBytes: number; directory?: string; dependenciesOnly?: boolean; main?: string }
export function repositoryDirectory(directory?: string): string {
  if (directory && (!isCanonicalVirtualWorkspaceRelativePath(directory) || directory.includes('\0'))) throw new Error('Invalid workspace directory')
  return directory ?? ''
}
export function initialRepositoryFiles<T extends { path: string }>(entries: T[], limits: RepositoryLimits): T[] {
  if (!limits.dependenciesOnly) return entries
  const typst = entries.filter((entry) => entry.path.toLowerCase().endsWith('.typ'))
  const main = limits.main ?? (entries.some((entry) => entry.path === 'main.typ') ? 'main.typ' : typst.length === 1 ? typst[0].path : undefined)
  if (!main) throw new Error('Choose a main file under Branch and main file, or turn off dependency-only loading')
  const entry = entries.find((entry) => entry.path === main)
  if (!entry) throw new Error(`The main file does not exist in this workspace: ${main}`)
  return [entry]
}
