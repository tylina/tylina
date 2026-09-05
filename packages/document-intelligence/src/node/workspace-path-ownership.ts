import { posix, win32 } from 'node:path'

/** Native ownership policy is injected at the protocol boundary, never bundled in Web. */
export function ownsDiskPath(rootPath: string, filePath: string): boolean {
  const path = win32.isAbsolute(rootPath) && !posix.isAbsolute(rootPath) ? win32 : posix
  if (!path.isAbsolute(rootPath) || !path.isAbsolute(filePath)) return false
  const relative = path.relative(path.resolve(rootPath), path.resolve(filePath))
  return relative !== '' && relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}
