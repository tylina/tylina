import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync
} from 'node:fs'
import {
  basename,
  isAbsolute,
  join,
  relative,
  sep
} from 'node:path'

const IGNORED_WORKSPACE_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  'target'
])

export function materializeElectronFixtureWorkspace({
  fixture,
  workspacePath
}) {
  if (!fixture.workspaceRoot) {
    const mainFilePath = join(workspacePath, basename(fixture.path))
    copyFileSync(fixture.path, mainFilePath, constants.COPYFILE_EXCL)
    return mainFilePath
  }

  const mainRelativePath = relative(fixture.workspaceRoot, fixture.path)
  if (
    !mainRelativePath ||
    isAbsolute(mainRelativePath) ||
    mainRelativePath === '..' ||
    mainRelativePath.startsWith(`..${sep}`)
  ) {
    throw new Error('External Electron fixture must be inside its workspace root')
  }

  assertCopyableWorkspace(fixture.workspaceRoot)
  copyWorkspaceContents(fixture.workspaceRoot, workspacePath)
  return join(workspacePath, mainRelativePath)
}

function copyWorkspaceContents(sourcePath, targetPath) {
  for (const entry of readdirSync(sourcePath, { withFileTypes: true })) {
    if (entry.isDirectory() && IGNORED_WORKSPACE_DIRECTORIES.has(entry.name)) {
      continue
    }
    if (entry.isSymbolicLink()) {
      throw new Error(`External Electron fixture contains a symlink: ${entry.name}`)
    }

    const entrySourcePath = join(sourcePath, entry.name)
    if (entry.isDirectory()) {
      const entryTargetPath = join(targetPath, entry.name)
      mkdirSync(entryTargetPath)
      copyWorkspaceContents(entrySourcePath, entryTargetPath)
      continue
    }
    if (!entry.isFile()) {
      throw new Error(`External Electron fixture contains an unsupported entry: ${entry.name}`)
    }
    copyFileSync(
      entrySourcePath,
      join(targetPath, entry.name),
      constants.COPYFILE_EXCL
    )
  }
}

function assertCopyableWorkspace(rootPath) {
  const pending = [rootPath]
  while (pending.length > 0) {
    const currentPath = pending.pop()
    const metadata = lstatSync(currentPath)
    if (metadata.isSymbolicLink()) {
      throw new Error(`External Electron fixture contains a symlink: ${currentPath}`)
    }
    if (!metadata.isDirectory()) continue
    for (const entry of readdirSync(currentPath, { withFileTypes: true })) {
      if (entry.isDirectory() && IGNORED_WORKSPACE_DIRECTORIES.has(entry.name)) {
        continue
      }
      if (entry.isSymbolicLink()) {
        throw new Error(`External Electron fixture contains a symlink: ${entry.name}`)
      }
      if (!entry.isDirectory() && !entry.isFile()) {
        throw new Error(`External Electron fixture contains an unsupported entry: ${entry.name}`)
      }
      if (entry.isDirectory()) pending.push(join(currentPath, entry.name))
    }
  }
}
