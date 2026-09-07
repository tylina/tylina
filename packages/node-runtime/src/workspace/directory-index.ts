import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { WorkspaceFileSystem, WorkspaceFileStat } from '@tylina/editor-host/workspace-file-system'
import { requireWorkspaceRelativePath } from './paths'

/** Only visited directories are indexed. Discovery is separate from observed storage changes. */
export class WorkspaceDirectoryIndex {
  readonly entries = new Map<string, WorkspaceFileStat>()
  private readonly listed = new Map<string, number>()
  revision = randomUUID()
  constructor(private readonly fs: WorkspaceFileSystem) {}

  observeEntry(path: string, info: WorkspaceFileStat) {
    const previous = this.entries.get(path)
    if (previous && (previous.kind !== info.kind || (info.kind === 'file' && previous.version !== info.version))) this.changed()
    if (!previous && this.entries.size >= 16_384) throw new Error('The directory index exceeds its metadata limit')
    this.entries.set(path, info)
  }

  forget(path: string) {
    if (this.entries.delete(path)) this.changed()
    this.listed.delete(path)
    for (const key of this.entries.keys()) if (key.startsWith(`${path}/`)) {
      this.entries.delete(key); this.listed.delete(key)
    }
  }

  changed() { this.revision = randomUUID() }

  async readDirectory(path: string, signal?: AbortSignal) {
    if (path) requireWorkspaceRelativePath(path)
    signal?.throwIfAborted()
    if ((await this.fs.stat(path, signal))?.kind !== 'directory') {
      this.forget(path)
      throw new Error('The project directory is missing')
    }
    if (!this.listed.has(path) && this.listed.size >= 512) throw new Error('Too many directories are open in this workspace')
    const entries = await this.fs.readDirectory(path, signal)
    signal?.throwIfAborted()
    if (entries.length > 4096) throw new Error('The requested directory exceeds 4096 entries')
    const next = new Map<string, WorkspaceFileStat>()
    for (const entry of entries) {
      const child = requireWorkspaceRelativePath(posix.join(path, entry.name))
      if (posix.basename(child) !== entry.name || next.has(child) || !['file', 'directory'].includes(entry.kind)) {
        throw new Error('Invalid filesystem directory entry')
      }
      next.set(child, entry)
    }
    const parent = (child: string) => posix.dirname(child) === '.' ? '' : posix.dirname(child)
    const prior = new Map([...this.entries].filter(([child]) => parent(child) === path))
    const additions = [...next.keys()].filter((child) => !this.entries.has(child)).length
    if (this.entries.size + additions > 16_384) throw new Error('The directory index exceeds its metadata limit')
    const discovered = this.listed.has(path)
    let changed = false
    for (const [child, info] of next) {
      const previous = prior.get(child)
      if ((!previous && discovered) || (previous && (previous.kind !== info.kind ||
        (info.kind === 'file' && previous.version !== info.version)))) changed = true
    }
    for (const child of prior.keys()) if (!next.has(child)) this.forget(child)
    for (const [child, info] of next) if (prior.has(child) && prior.get(child)!.kind !== info.kind) this.forget(child)
    for (const [child, info] of next) this.entries.set(child, info)
    if (changed) this.changed()
    this.listed.set(path, Date.now())
    return entries
  }

  async refresh(force: boolean, signal?: AbortSignal) {
    if (!this.listed.has('')) await this.readDirectory('', signal)
    for (const [path, observedAt] of [...this.listed]) {
      if (this.listed.has(path) && (force || Date.now() - observedAt > 5000)) await this.readDirectory(path, signal)
    }
  }

  clear() { this.entries.clear(); this.listed.clear() }
}
