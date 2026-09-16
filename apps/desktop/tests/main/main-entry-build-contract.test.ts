import { describe, expect, it } from 'vitest'

import {
  assertDesktopMainEntrypoints
} from '../../build-config/main-entry-contract'

const VALID_MAIN_CODE = [
  'const lock = app.requestSingleInstanceLock()',
  'void app.whenReady().then(createWindow)'
].join('\n')
const VALID_MCP_CODE = [
  'process.env.TYLINA_MCP_WORKSPACE_ROOT',
  'process.env.TYLINA_MCP_SIDECAR_COMMAND'
].join('\n')

describe('desktop main entry build contract', () => {
  it('accepts the Electron and MCP entrypoint markers', () => {
    expect(() => assertDesktopMainEntrypoints({
      'index.js': { type: 'chunk', code: VALID_MAIN_CODE },
      'tylina-mcp.js': { type: 'chunk', code: VALID_MCP_CODE }
    })).not.toThrow()
  })

  it('rejects an empty Electron entrypoint', () => {
    expect(() => assertDesktopMainEntrypoints({
      'index.js': { type: 'chunk', code: '' },
      'tylina-mcp.js': { type: 'chunk', code: VALID_MCP_CODE }
    })).toThrow(/index\.js.*empty/iu)
  })

  it('rejects a truncated MCP entrypoint', () => {
    expect(() => assertDesktopMainEntrypoints({
      'index.js': { type: 'chunk', code: VALID_MAIN_CODE },
      'tylina-mcp.js': { type: 'chunk', code: 'export {}' }
    })).toThrow(/tylina-mcp\.js.*TYLINA_MCP_WORKSPACE_ROOT/u)
  })

  it('rejects Electron imports from the standalone MCP entrypoint', () => {
    expect(() => assertDesktopMainEntrypoints({
      'index.js': { type: 'chunk', code: VALID_MAIN_CODE },
      'tylina-mcp.js': {
        type: 'chunk',
        code: `${VALID_MCP_CODE}\nimport { net } from "electron"`
      }
    })).toThrow(/ELECTRON_RUN_AS_NODE.*Electron module/u)
  })
})
