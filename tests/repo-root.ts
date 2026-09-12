import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const workspaceMarker = 'pnpm-workspace.yaml'

export function findRepoRootPath(startPath: string = process.cwd()): string {
  let candidate = resolve(startPath)

  while (!existsSync(resolve(candidate, workspaceMarker))) {
    const parent = dirname(candidate)
    if (parent === candidate) {
      throw new Error(
        `Could not find ${workspaceMarker} above test working directory: ${startPath}`
      )
    }
    candidate = parent
  }

  return candidate
}
