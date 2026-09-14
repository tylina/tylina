import { join } from 'node:path'

import { createTylinaMcpServerDefinition, type TylinaMcpLaunchOptions } from './tylina-mcp-launch'
import type { TylinaMcpAppControlServer } from './tylina-mcp-app-control'

export function createBuiltInMcpLauncher(
  server: TylinaMcpAppControlServer,
  options: Omit<TylinaMcpLaunchOptions, 'rootPath' | 'mainFilePath' | 'control'>
) {
  return async ({ cwd, workspaceIdentityPath, mainFilePath }: {
    cwd: string; workspaceIdentityPath: string; mainFilePath: string | null
  }) => {
    const control = await server.createSession({ rootPath: cwd, workspaceIdentityPath })
    try {
      return createTylinaMcpServerDefinition({ ...options, rootPath: cwd, mainFilePath, control })
    } catch (error) {
      server.revokeSession(control.token)
      throw error
    }
  }
}

/** OCR workers require physical files outside app.asar in packaged Electron. */
export function resolveBuiltInMcpOcrAssetsRoot({
  isPackaged,
  resourcesPath,
  appPath
}: {
  isPackaged: boolean
  resourcesPath: string
  appPath: string
}): string {
  return isPackaged
    ? join(resourcesPath, 'app.asar.unpacked', 'out', 'renderer')
    : join(appPath, 'out', 'renderer')
}
