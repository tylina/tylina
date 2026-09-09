import { resolve } from 'node:path'
import { resolvePackagedRuntime } from './packaged-runtime.mjs'

const packaged = resolvePackagedRuntime({ repoRootPath: resolve(import.meta.dirname, '../..') })
process.env.TYLINA_PACKAGED_EXECUTABLE = packaged.executablePath
await import('../../apps/desktop/tests/integrations/electron-external-connection.mjs')
