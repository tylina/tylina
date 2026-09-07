import { lstat, readFile } from 'node:fs/promises'
import { isAbsolute, parse, resolve } from 'node:path'
import type { PersistedRecentEntry } from '@tylina/editor-host/workspace-persistence'
import { parsePersistedWorkspaceRecent } from './normalization'

/** Only explicitly selected, persisted library entries may trash native files. */
export async function trashRecentContents(entry: PersistedRecentEntry, recentFilePath: string,
  trashPath: (path: string) => Promise<void>) {
  const recent = parsePersistedWorkspaceRecent(await readFile(recentFilePath, 'utf8'))
  if (!recent.recentEntries.some((item) => item.kind === entry.kind && item.rootPath === entry.rootPath)) {
    throw new Error('The workspace is no longer in the library. Refresh and try again.')
  }
  const target = entry.rootPath
  if (!isAbsolute(target) || resolve(target) === parse(target).root || entry.kind === 'untitled') {
    throw new Error('Invalid workspace deletion target')
  }
  try { await lstat(target) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  await trashPath(target)
}
