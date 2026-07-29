import { resolve } from 'node:path'

import { resolvePackagedRuntime } from './packaged-runtime.mjs'

const repoRootPath = resolve(import.meta.dirname, '../..')
const packaged = resolvePackagedRuntime({ repoRootPath })
process.env.TYLINA_ELECTRON_SMOKE_EXECUTABLE = packaged.executablePath
await import('./agent-quick-insert-smoke.mjs')
