import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  writeFileSync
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

  assertCopyableWorkspace(fixture.workspaceRoot, fixture.workspaceProjectRoot)
  copyWorkspaceContents(
    fixture.workspaceRoot,
    workspacePath,
    fixture.workspaceProjectRoot
  )
  return join(workspacePath, mainRelativePath)
}

function copyWorkspaceContents(sourcePath, targetPath, projectRootPath) {
  for (const entry of readdirSync(sourcePath, { withFileTypes: true })) {
    if (entry.isDirectory() && IGNORED_WORKSPACE_DIRECTORIES.has(entry.name)) {
      continue
    }
    const entrySourcePath = join(sourcePath, entry.name)
    if (entry.isSymbolicLink()) {
      if (projectRootPath && !isPathAtOrInside(projectRootPath, entrySourcePath)) {
        continue
      }
      throw new Error(`External Electron fixture contains a symlink: ${entry.name}`)
    }

    if (entry.isDirectory()) {
      const entryTargetPath = join(targetPath, entry.name)
      mkdirSync(entryTargetPath)
      copyWorkspaceContents(entrySourcePath, entryTargetPath, projectRootPath)
      continue
    }
    if (!entry.isFile()) {
      throw new Error(`External Electron fixture contains an unsupported entry: ${entry.name}`)
    }
    const entryTargetPath = join(targetPath, entry.name)
    if (projectRootPath && !isPathAtOrInside(projectRootPath, entrySourcePath)) {
      writeFileSync(entryTargetPath, '', { flag: 'wx' })
    } else {
      copyFileSync(entrySourcePath, entryTargetPath, constants.COPYFILE_EXCL)
    }
  }
}

function isPathAtOrInside(rootPath, candidatePath) {
  const relativePath = relative(rootPath, candidatePath)
  return (
    relativePath === '' ||
    (
      !isAbsolute(relativePath) &&
      relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`)
    )
  )
}

function assertCopyableWorkspace(rootPath, projectRootPath) {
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
      const entryPath = join(currentPath, entry.name)
      if (entry.isSymbolicLink()) {
        if (projectRootPath && !isPathAtOrInside(projectRootPath, entryPath)) {
          continue
        }
        throw new Error(`External Electron fixture contains a symlink: ${entry.name}`)
      }
      if (!entry.isDirectory() && !entry.isFile()) {
        throw new Error(`External Electron fixture contains an unsupported entry: ${entry.name}`)
      }
      if (entry.isDirectory()) pending.push(entryPath)
    }
  }
}
