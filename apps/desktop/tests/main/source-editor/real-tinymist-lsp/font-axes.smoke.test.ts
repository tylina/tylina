import { mkdtemp, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import { createTinymistLspTransport } from '@tylina/node-runtime/lsp-transport'
import { fontUrls } from '../../../../../../packages/wasm-runtime/generated/asset-urls.js'
import { normalizeFontResource, fontWeightLabel } from '../../../../../../packages/editor/src/fonts/model'
import { handleTinymistSmokeServerRequest, initializeSmokeLanguageServer, requestWithTimeout } from './helpers'

test.skipIf(process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE !== '1')(
  'real font resources preserve variable axes from the bundled Fira Code file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tylina-font-axes-'))
    const url = Object.values(fontUrls).find((url) => new URL(url).pathname.endsWith('/FiraCode-Variable.ttf'))
    expect(url).toBeDefined()
    await copyFile(fileURLToPath(url!), join(directory, 'variable.ttf'))
    const transport = createTinymistLspTransport({ process: createDefaultTinymistLspProcessOptions() })
    const stop = transport.onRequest(handleTinymistSmokeServerRequest)
    try {
      await initializeSmokeLanguageServer({ transport, rootPath: directory, rootUri: pathToFileURL(directory).href,
        initializationOptions: { fontPaths: [directory], systemFonts: false } })
      const resource = await requestWithTimeout(transport.request('workspace/executeCommand', {
        command: 'tinymist.getResources', arguments: ['/fonts']
      }), 'read variable font axes')
      const family = normalizeFontResource(resource).find((family) => family.name === 'Fira Code')
      expect(family).toBeDefined()
      expect(family!.variants[0].axes).toContainEqual({ tag: 'wght', min: 300, max: 700, default: 300 })
      expect(fontWeightLabel(family!.variants[0])).toBe('Weight 300–700')
    } finally { stop(); transport.dispose(); await rm(directory, { recursive: true, force: true }) }
  }, 60_000
)
