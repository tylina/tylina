import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'

export function createDefaultTinymistLspProcessOptions(
  startPath = process.cwd(),
  runtime: {
    resourcesPath?: string
    platform?: NodeJS.Platform
  } = {}
): LspProcessOptions {
  const rootPath = findRepoRoot(startPath)
  const configuredCommand = process.env.TYLINA_TINYMIST_LSP_COMMAND?.trim()

  if (configuredCommand) {
    return {
      command: configuredCommand,
      args: ['lsp'],
      cwd: rootPath
    }
  }

  const executable = (runtime.platform ?? process.platform) === 'win32'
    ? 'tinymist.exe'
    : 'tinymist'
  const resourcesPath = runtime.resourcesPath ?? readElectronResourcesPath()
  const binaryCandidates = [
    resourcesPath ? join(resourcesPath, 'runtime', executable) : null,
    join(rootPath, 'apps/desktop/resources/runtime', executable)
  ]

  for (const binaryPath of binaryCandidates) {
    if (binaryPath && existsSync(binaryPath)) {
      return {
        command: binaryPath,
        args: ['lsp'],
        cwd: rootPath
      }
    }
  }

  return {
    command: executable,
    args: ['lsp'],
    cwd: rootPath
  }
}

function findRepoRoot(startPath: string): string {
  let currentPath = startPath

  while (true) {
    if (existsSync(join(currentPath, 'Cargo.toml'))) {
      return currentPath
    }

    const parentPath = dirname(currentPath)
    if (parentPath === currentPath) {
      return startPath
    }

    currentPath = parentPath
  }
}

function readElectronResourcesPath(): string | undefined {
  return (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
}

