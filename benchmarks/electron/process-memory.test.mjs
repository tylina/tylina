import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  collectProcessTree,
  parsePosixProcessTable,
  sampleElectronProcessMemory
} from './process-memory.mjs'

const processTable = [
  ' 100 1 50000 node electron-vite dev',
  ' 101 100 120000 /Applications/Electron.app/Contents/MacOS/Electron .',
  ' 102 101 70000 Electron Helper --type=gpu-process',
  ' 103 101 140000 Electron Helper (Renderer) --type=renderer',
  ' 104 101 30000 target/release/tylina-tinymist --serve',
  ' 105 101 40000 /usr/local/bin/tinymist lsp',
  ' 200 1 90000 unrelated'
].join('\n')

test('collects only the launched Electron process tree', () => {
  const records = parsePosixProcessTable(processTable)
  assert.deepEqual(
    collectProcessTree(records, 100).map((record) => record.pid),
    [100, 101, 102, 103, 104, 105]
  )
})

test('reports total and role-specific Electron RSS in bytes', () => {
  assert.deepEqual(sampleElectronProcessMemory(100, {
    readProcessTable: () => parsePosixProcessTable(processTable)
  }), {
    totalRssBytes: 450000 * 1024,
    processCount: 6,
    rssBytesByRole: {
      'dev-server': 50000 * 1024,
      'electron-main': 120000 * 1024,
      gpu: 70000 * 1024,
      renderer: 140000 * 1024,
      sidecar: 30000 * 1024,
      lsp: 40000 * 1024
    }
  })
})
