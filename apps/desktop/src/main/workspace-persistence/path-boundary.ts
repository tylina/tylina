import { isAbsolute, relative, resolve, sep } from 'node:path'

export function isPathInsideWorkspace({
  rootPath,
  path,
  allowRoot
}: {
  rootPath: string
  path: string
  allowRoot: boolean
}): boolean {
  const pathFromRoot = relative(resolve(rootPath), resolve(path))
  if (pathFromRoot === '') {
    return allowRoot
  }

  return pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot)
}

export function isSafeWorkspaceEntryName(name: string): boolean {
  const trimmedName = name.trim()
  return (
    trimmedName.length > 0 &&
    trimmedName === name &&
    !trimmedName.includes('/') &&
    !trimmedName.includes('\\') &&
    trimmedName !== '.' &&
    trimmedName !== '..' &&
    !trimmedName.includes('\r') &&
    !trimmedName.includes('\n')
  )
}
