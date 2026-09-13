import { mkdir, realpath, rm, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { parseRepositoryLocation } from '@tylina/repository'
import { parseWorkspaceAddress } from '@tylina/editor-host/workspace-address'
import { workspaceLinkAddress, type WorkspaceLinkOpenRequest } from '@tylina/editor-host/workspace-links'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { canonicalDirectory, runGit } from './process'

export function repositoryCloneAddress(request: WorkspaceLinkOpenRequest) {
  if (!request || typeof request.id !== 'string' || !request.id || request.id.length > 256 ||
      typeof request.url !== 'string' || request.url.length > 4096) throw new Error('Invalid repository request')
  const address = workspaceLinkAddress(request, parseWorkspaceAddress(new URL(request.url)))
  if (address.target.kind !== 'repository') throw new Error('A browser-local workspace cannot be cloned. Use its repository link.')
  const { location } = parseRepositoryLocation(address.target.url, address.target.provider)
  for (const value of [address.directory, address.main, address.file]) {
    if (value != null && (typeof value !== 'string' || !isCanonicalVirtualWorkspaceRelativePath(value) || value.includes('\0'))) {
      throw new Error('Use a relative path inside the workspace')
    }
  }
  if (address.target.ref !== undefined && (typeof address.target.ref !== 'string' || !address.target.ref || address.target.ref.length > 1024)) {
    throw new Error('Invalid Git reference')
  }
  return { address, location, name: basename(new URL(location.url).pathname) }
}

/** Creates an exclusive local working copy. Only the directory created by this call is removed on failure. */
export async function cloneRepository(request: WorkspaceLinkOpenRequest, parentPath: string, signal: AbortSignal) {
  const { address, location, name } = repositoryCloneAddress(request)
  const parent = await canonicalDirectory(parentPath)
  signal.throwIfAborted()
  const repositoryPath = await reserveDirectory(parent, decodeURIComponent(name))
  const git = (args: string[]) => runGit(repositoryPath, ['-c', 'core.hooksPath=', ...args], undefined, {}, signal)
  try {
    await git(['clone', '--no-checkout', '--', location.url, repositoryPath])
    const output = await git(['for-each-ref', '--format=%(refname)%00%(objectname)', 'refs/heads', 'refs/remotes/origin', 'refs/tags'])
    const refs = new Map(output.toString('utf8').trimEnd().split('\n').filter(Boolean).map((line) => {
      const [ref, oid] = line.split('\0'); return [ref, oid] as const
    }))
    const resolveRef = async (name: string) => {
      for (const ref of [`refs/heads/${name}`, `refs/remotes/origin/${name}`, `refs/tags/${name}`]) {
        if (refs.has(ref)) return ref
      }
      if (/^[a-fA-F0-9]{7,64}$/.test(name)) {
        try { return (await git(['rev-parse', '--verify', '--end-of-options', `${name}^{commit}`])).toString('ascii').trim() }
        catch { signal.throwIfAborted() }
      }
      return null
    }
    let ref = address.target.kind === 'repository' ? address.target.ref : undefined
    let linkedPath: string | undefined
    if (location.tail) {
      for (let count = location.tail.length - (location.kind === 'blob' ? 1 : 0); count >= 1; count--) {
        const candidate = location.tail.slice(0, count).join('/')
        if (await resolveRef(candidate)) { ref ??= candidate; linkedPath = location.tail.slice(count).join('/') || undefined; break }
      }
      if (linkedPath === undefined && !ref) throw new Error('The linked branch or commit does not exist')
    }
    if (ref) {
      const resolved = await resolveRef(ref)
      if (!resolved) throw new Error(`Git branch, tag or commit was not found: ${ref}`)
      if (resolved.startsWith('refs/remotes/origin/')) await git(['checkout', '--no-guess', '-b', ref, '--track', resolved])
      else if (resolved.startsWith('refs/heads/')) await git(['checkout', '--no-guess', ref, '--'])
      else await git(['checkout', '--detach', resolved, '--'])
    } else await git(['reset', '--hard', 'HEAD'])
    const directory = address.directory ?? (location.kind === 'tree' ? linkedPath : undefined)
    const rootPath = directory ? await containedPath(repositoryPath, directory, 'directory') : await realpath(repositoryPath)
    let main = address.main
    if (main === undefined && location.kind === 'blob' && linkedPath) {
      const file = await containedPath(repositoryPath, linkedPath, 'file')
      main = relative(rootPath, file).split(sep).join('/')
      if (!isCanonicalVirtualWorkspaceRelativePath(main)) throw new Error('The linked main file is outside the workspace subdirectory')
    }
    const mainFilePath = main ? await containedPath(rootPath, main, 'file') : null
    const activeFilePath = address.file ? await containedPath(rootPath, address.file, 'file') : mainFilePath
    signal.throwIfAborted()
    return { rootPath, repositoryPath, mainFilePath, activeFilePath, main, file: address.file, view: address.view }
  } catch (error) {
    await rm(repositoryPath, { recursive: true, force: true })
    throw error
  }
}

async function reserveDirectory(parent: string, name: string): Promise<string> {
  for (let suffix = 0; suffix < 1000; suffix++) {
    const path = join(parent, suffix ? `${name}-${suffix}` : name)
    try { await mkdir(path); return path }
    catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error }
  }
  throw new Error('Choose another folder for this repository')
}

async function containedPath(root: string, path: string, kind: 'file' | 'directory') {
  if (!isCanonicalVirtualWorkspaceRelativePath(path)) throw new Error('Use a relative workspace path')
  const resolvedRoot = await realpath(root)
  const resolved = await realpath(join(resolvedRoot, ...path.split('/')))
  const inside = relative(resolvedRoot, resolved)
  if (isAbsolute(inside) || inside === '..' || inside.startsWith(`..${sep}`)) throw new Error('The path leaves the cloned repository')
  const metadata = await stat(resolved)
  if (kind === 'directory' ? !metadata.isDirectory() : !metadata.isFile()) throw new Error(`The linked ${kind} does not exist`)
  return resolved
}
