import type { McpServerStdio } from '@agentclientprotocol/sdk'
import {
  posix,
  win32
} from 'node:path'

import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'
import type {
  SidecarProcessOptions
} from '../document-intelligence/service'
import {
  TYLINA_MCP_CONTROL_ENV,
  type TylinaMcpAppControlSession
} from './tylina-mcp-app-control'

const TYLINA_MCP_NAME = 'Tylina'
type WorkspacePathImplementation = Pick<
  typeof posix,
  'isAbsolute' | 'relative' | 'resolve' | 'sep'
>

export interface TylinaMcpLaunchOptions {
  executablePath: string
  entrypointPath: string
  rootPath: string
  mainFilePath: string | null
  skillsRootPath: string
  ocrAssetsRootPath: string
  sidecar: SidecarProcessOptions
  control: TylinaMcpAppControlSession
}

export function createTylinaMcpServerDefinition({
  executablePath,
  entrypointPath,
  rootPath,
  mainFilePath,
  skillsRootPath,
  ocrAssetsRootPath,
  sidecar,
  control
}: TylinaMcpLaunchOptions): McpServerStdio {
  return {
    name: TYLINA_MCP_NAME,
    command: executablePath,
    args: [entrypointPath],
    env: [
      { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
      { name: 'TYLINA_MCP_WORKSPACE_ROOT', value: rootPath },
      ...(mainFilePath
        ? [{ name: 'TYLINA_MCP_MAIN_FILE', value: mainFilePath }]
        : []),
      { name: 'TYLINA_MCP_SKILLS_ROOT', value: skillsRootPath },
      { name: 'TYLINA_MCP_OCR_ASSETS_ROOT', value: ocrAssetsRootPath },
      { name: TYLINA_MCP_CONTROL_ENV.endpoint, value: control.endpoint },
      { name: TYLINA_MCP_CONTROL_ENV.token, value: control.token },
      { name: 'TYLINA_MCP_SIDECAR_COMMAND', value: sidecar.command },
      {
        name: 'TYLINA_MCP_SIDECAR_ARGS',
        value: JSON.stringify(sidecar.args)
      },
      ...(sidecar.cwd
        ? [{ name: 'TYLINA_MCP_SIDECAR_CWD', value: sidecar.cwd }]
        : [])
    ]
  }
}

export function resolveWorkspaceAgentMainFilePath({
  cwd,
  relativePath,
  path = process.platform === 'win32' ? win32 : posix
}: {
  cwd: string
  relativePath: string | null | undefined
  path?: WorkspacePathImplementation
}): string | null {
  if (relativePath == null) return null
  if (!isCanonicalVirtualWorkspaceRelativePath(relativePath)) {
    throw new Error('ACP main file path is invalid')
  }
  const resolved = path.resolve(cwd, ...relativePath.split('/'))
  const relative = path.relative(cwd, resolved)
  if (
    relative.length === 0 ||
    path.isAbsolute(relative) ||
    relative.split(path.sep).includes('..')
  ) {
    throw new Error('ACP main file path is invalid')
  }
  return resolved
}
