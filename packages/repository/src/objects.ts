import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export type GitObjectKind = 'blob' | 'tree' | 'commit'
export interface GitObject { oid: string; type: GitObjectKind; bytes: Uint8Array<ArrayBuffer> }
export interface GitFile { path: string; sha: string; mode: '100644' | '100755' }
export interface GitAuthor { name: string; email: string }
export interface GitCommit { tree: string; parents: string[]; author: GitAuthor; timestamp: number; message: string }

export async function gitObject(type: GitObjectKind, bytes: Uint8Array<ArrayBuffer>): Promise<GitObject> {
  bytes = bytes.slice()
  const header = new TextEncoder().encode(`${type} ${bytes.length}\0`)
  const object = new Uint8Array(header.length + bytes.length)
  object.set(header); object.set(bytes, header.length)
  const oid = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', object)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { oid, type, bytes }
}

export async function gitBlobId(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return (await gitObject('blob', bytes)).oid
}

export function requireObjectId(value: string): void {
  if (typeof value !== 'string' || value.length !== 40 || Array.from(value).some((character) => !'0123456789abcdef'.includes(character))) {
    throw new Error('Invalid Git object ID')
  }
}

export function gitCommitBytes(commit: GitCommit): Uint8Array<ArrayBuffer> {
  requireObjectId(commit.tree)
  commit.parents.forEach(requireObjectId)
  for (const value of [commit.author.name, commit.author.email]) {
    if (!value.trim() || Array.from(value).some((character) => ['\n', '\r', '\0', '<', '>'].includes(character))) {
      throw new Error('Use an author name and email without line breaks or angle brackets')
    }
  }
  if (!Number.isSafeInteger(commit.timestamp) || commit.timestamp < 0) throw new Error('Invalid Git commit date')
  if (!commit.message.trim() || commit.message.includes('\0')) throw new Error('Write a commit message')
  const identity = `${commit.author.name} <${commit.author.email}> ${commit.timestamp} +0000`
  const message = commit.message.endsWith('\n') ? commit.message : `${commit.message}\n`
  return new TextEncoder().encode([`tree ${commit.tree}`, ...commit.parents.map((oid) => `parent ${oid}`),
    `author ${identity}`, `committer ${identity}`, '', message].join('\n'))
}

/** Git trees use byte ordering and a trailing slash for comparing directory names. */
export async function gitTreeObjects(files: readonly GitFile[]): Promise<{ tree: string; objects: GitObject[] }> {
  interface Directory { entries: Map<string, Directory | GitFile> }
  const root: Directory = { entries: new Map() }
  for (const file of files) {
    if (!isCanonicalVirtualWorkspaceRelativePath(file.path) || file.path.includes('\0')) throw new Error('Invalid Git file path')
    requireObjectId(file.sha)
    if (file.mode !== '100644' && file.mode !== '100755') throw new Error('Unsupported Git file mode')
    const segments = file.path.split('/')
    let directory = root
    for (const segment of segments.slice(0, -1)) {
      const existing = directory.entries.get(segment)
      if (existing && !('entries' in existing)) throw new Error('Git file conflicts with its parent directory')
      const child: Directory = existing ?? { entries: new Map() }
      directory.entries.set(segment, child)
      directory = child
    }
    const name = segments.at(-1)!
    if (directory.entries.has(name)) throw new Error('Duplicate Git file path')
    directory.entries.set(name, file)
  }
  const objects: GitObject[] = []
  const write = async (directory: Directory): Promise<string> => {
    const entries = await Promise.all(Array.from(directory.entries, async ([name, value]) => {
      const folder = 'entries' in value
      const sha = folder ? await write(value) : value.sha
      const prefix = new TextEncoder().encode(`${folder ? '40000' : value.mode} ${name}\0`)
      const bytes = new Uint8Array(prefix.length + 20)
      bytes.set(prefix)
      for (let index = 0; index < 20; index++) bytes[prefix.length + index] = Number.parseInt(sha.slice(index * 2, index * 2 + 2), 16)
      return { key: new TextEncoder().encode(name + (folder ? '/' : '')), bytes }
    }))
    entries.sort((left, right) => compareBytes(left.key, right.key))
    const bytes = new Uint8Array(entries.reduce((size, entry) => size + entry.bytes.length, 0))
    let offset = 0
    for (const entry of entries) { bytes.set(entry.bytes, offset); offset += entry.bytes.length }
    const object = await gitObject('tree', bytes)
    objects.push(object)
    return object.oid
  }
  const tree = await write(root)
  return { tree, objects }
}

function compareBytes(left: Uint8Array, right: Uint8Array): number {
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] !== right[index]) return left[index] - right[index]
  }
  return left.length - right.length
}
