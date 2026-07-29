import {
  dirname,
  join,
  resolve
} from 'node:path'

export function resolvePackagedRuntime({
  repoRootPath,
  executable = process.env.TYLINA_PACKAGED_EXECUTABLE,
  resources = process.env.TYLINA_PACKAGED_RESOURCES,
  platform = process.platform,
  arch = process.arch
}) {
  const executablePath = executable?.trim()
    ? resolve(executable)
    : defaultPackagedExecutable(repoRootPath, { platform, arch })
  const resourcesPath = resources?.trim()
    ? resolve(resources)
    : platform === 'darwin'
      ? resolve(dirname(executablePath), '../Resources')
      : join(dirname(executablePath), 'resources')
  return { executablePath, resourcesPath }
}

export function defaultPackagedExecutable(
  repoRootPath,
  {
    platform = process.platform,
    arch = process.arch
  } = {}
) {
  if (platform === 'darwin') {
    const directory = arch === 'x64'
      ? 'mac'
      : `mac-${arch}`
    return join(
      repoRootPath,
      'release',
      directory,
      'Tylina.app',
      'Contents',
      'MacOS',
      'Tylina'
    )
  }
  if (platform === 'win32') {
    const directory = arch === 'x64'
      ? 'win-unpacked'
      : `win-${arch}-unpacked`
    return join(repoRootPath, 'release', directory, 'Tylina.exe')
  }
  const directory = arch === 'x64'
    ? 'linux-unpacked'
    : `linux-${arch}-unpacked`
  return join(repoRootPath, 'release', directory, 'tylina')
}
