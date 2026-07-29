import type { Plugin } from 'vite'

interface BundleEntry {
  readonly type: string
  readonly code?: string
}

type DesktopMainBundle = Record<string, BundleEntry>

const REQUIRED_ENTRY_MARKERS = {
  'index.js': [
    'requestSingleInstanceLock',
    'whenReady'
  ],
  'tylina-mcp.js': [
    'TYLINA_MCP_WORKSPACE_ROOT',
    'TYLINA_MCP_SIDECAR_COMMAND'
  ]
} as const

function requireChunkCode(
  bundle: DesktopMainBundle,
  fileName: keyof typeof REQUIRED_ENTRY_MARKERS
): string {
  const entry = bundle[fileName]
  if (!entry) {
    throw new Error(`Desktop main build is missing ${fileName}`)
  }
  if (entry.type !== 'chunk') {
    throw new Error(`Desktop main build emitted ${fileName} as ${entry.type}, not a chunk`)
  }
  if (!entry.code?.trim()) {
    throw new Error(`Desktop main build entrypoint ${fileName} is empty`)
  }
  return entry.code
}

export function assertDesktopMainEntrypoints(bundle: DesktopMainBundle): void {
  for (const [fileName, markers] of Object.entries(REQUIRED_ENTRY_MARKERS)) {
    const code = requireChunkCode(
      bundle,
      fileName as keyof typeof REQUIRED_ENTRY_MARKERS
    )
    for (const marker of markers) {
      if (!code.includes(marker)) {
        throw new Error(
          `Desktop main build entrypoint ${fileName} is missing required marker ${marker}`
        )
      }
    }
  }
}

export function createDesktopMainEntryContractPlugin(): Plugin {
  return {
    name: 'tylina-desktop-main-entry-contract',
    generateBundle(_outputOptions, bundle) {
      assertDesktopMainEntrypoints(bundle)
    }
  }
}
