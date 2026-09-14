import { posix, win32 } from 'node:path'
import { describe, expect, test } from 'vitest'

import {
  createTylinaMcpServerDefinition,
  resolveWorkspaceAgentMainFilePath
} from '../../../src/main/workspace-agent/tylina-mcp-launch'
import { resolveBuiltInMcpOcrAssetsRoot } from '../../../src/main/workspace-agent/built-in-mcp'

describe('Tylina MCP launch configuration', () => {
  test('builds a packaged stdio launch without shell parsing', () => {
    expect(createTylinaMcpServerDefinition({
      executablePath: '/Applications/Tylina.app/Contents/MacOS/Tylina',
      entrypointPath:
        '/Applications/Tylina.app/Contents/Resources/app.asar/out/main/tylina-mcp.js',
      rootPath: '/workspace',
      mainFilePath: '/workspace/paper.typ',
      skillsRootPath: '/Applications/Tylina.app/Contents/Resources/skills',
      ocrAssetsRootPath:
        '/Applications/Tylina.app/Contents/Resources/app.asar.unpacked/out/renderer',
      control: {
        endpoint: 'http://127.0.0.1:39123/v1/control',
        token: 'session-token'
      },
      sidecar: {
        command:
          '/Applications/Tylina.app/Contents/Resources/runtime/tylina-tinymist',
        args: ['--serve'],
        cwd: '/workspace'
      }
    })).toEqual({
      name: 'Tylina',
      command: '/Applications/Tylina.app/Contents/MacOS/Tylina',
      args: [
        '/Applications/Tylina.app/Contents/Resources/app.asar/out/main/tylina-mcp.js'
      ],
      env: expect.arrayContaining([
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
        { name: 'TYLINA_MCP_WORKSPACE_ROOT', value: '/workspace' },
        { name: 'TYLINA_MCP_MAIN_FILE', value: '/workspace/paper.typ' },
        {
          name: 'TYLINA_MCP_SKILLS_ROOT',
          value: '/Applications/Tylina.app/Contents/Resources/skills'
        },
        {
          name: 'TYLINA_MCP_OCR_ASSETS_ROOT',
          value:
            '/Applications/Tylina.app/Contents/Resources/app.asar.unpacked/out/renderer'
        },
        {
          name: 'TYLINA_MCP_CONTROL_ENDPOINT',
          value: 'http://127.0.0.1:39123/v1/control'
        },
        { name: 'TYLINA_MCP_CONTROL_TOKEN', value: 'session-token' }
      ])
    })
  })

  test('resolves physical OCR assets inside and outside packaged Electron', () => {
    expect(resolveBuiltInMcpOcrAssetsRoot({
      isPackaged: true,
      resourcesPath: '/Applications/Tylina.app/Contents/Resources',
      appPath: '/Applications/Tylina.app/Contents/Resources/app.asar'
    })).toBe('/Applications/Tylina.app/Contents/Resources/app.asar.unpacked/out/renderer')
    expect(resolveBuiltInMcpOcrAssetsRoot({
      isPackaged: false,
      resourcesPath: '/Electron/Resources',
      appPath: '/workspace/apps/desktop'
    })).toBe('/workspace/apps/desktop/out/renderer')
  })

  test('resolves canonical relative main files with host path semantics', () => {
    expect(resolveWorkspaceAgentMainFilePath({
      cwd: '/workspace',
      relativePath: 'chapters/main.typ',
      path: posix
    })).toBe('/workspace/chapters/main.typ')
    expect(resolveWorkspaceAgentMainFilePath({
      cwd: 'C:\\Users\\Ada\\Paper',
      relativePath: 'chapters/main.typ',
      path: win32
    })).toBe('C:\\Users\\Ada\\Paper\\chapters\\main.typ')
  })

  test('does not guess or accept paths outside the canonical relative protocol', () => {
    expect(resolveWorkspaceAgentMainFilePath({
      cwd: '/workspace',
      relativePath: null,
      path: posix
    })).toBeNull()
    expect(() => resolveWorkspaceAgentMainFilePath({
      cwd: '/workspace',
      relativePath: '../outside.typ',
      path: posix
    })).toThrow('invalid')
    expect(() => resolveWorkspaceAgentMainFilePath({
      cwd: 'C:\\workspace',
      relativePath: 'C:\\outside.typ',
      path: win32
    })).toThrow('invalid')
  })
})
